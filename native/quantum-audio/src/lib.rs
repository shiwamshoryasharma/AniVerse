pub const MAX_FRAMES: usize = 128;
pub const MAX_CHANNELS: usize = 8;
pub type Input = [[f32; MAX_FRAMES]; MAX_CHANNELS];
pub type Output = [[f32; MAX_FRAMES]; 2];

const HISTORY: usize = 128;
const AMBIENCE: usize = 2048;
// Make-up gain for the virtualized path so enabling it never sounds quieter.
const MAKEUP: f32 = 1.22;
const LOW_SHELF_GAIN: f32 = 0.333_521_43; // 10^(2.5/20) - 1
const CENTER: f32 = std::f32::consts::FRAC_1_SQRT_2;
// 8D headphones: pitch bands above the bass, each placed where the mix puts it.
const BANDS: usize = 3;

#[derive(Clone, Copy)]
enum Position {
    Front(usize),
    Side(usize),
    Rear(usize),
    Center,
    Lfe,
}

const FRONT: [Position; 2] = [Position::Front(0), Position::Front(1)];
const QUAD: [Position; 4] = [FRONT[0], FRONT[1], Position::Side(0), Position::Side(1)];
const SURROUND: [Position; 6] = [
    FRONT[0],
    FRONT[1],
    Position::Center,
    Position::Lfe,
    QUAD[2],
    QUAD[3],
];
// Conventional Chromium 7.1 ordering: FL, FR, FC, LFE, BL, BR, SL, SR.
const SURROUND_BACK: [Position; 8] = [
    FRONT[0],
    FRONT[1],
    Position::Center,
    Position::Lfe,
    Position::Rear(0),
    Position::Rear(1),
    Position::Side(0),
    Position::Side(1),
];

#[derive(Clone, Copy)]
struct Tap {
    whole: usize,
    fraction: f32,
}

impl Tap {
    fn new(seconds: f32, rate: f32) -> Self {
        let samples = seconds * rate;
        let whole = samples as usize;
        Self {
            whole,
            fraction: samples - whole as f32,
        }
    }

    fn bounded(seconds: f32, rate: f32, capacity: usize) -> Self {
        Self::new(seconds.min((capacity - 2) as f32 / rate), rate)
    }

    fn read<const N: usize>(self, history: &[f32; N], cursor: usize) -> f32 {
        let index = cursor.wrapping_sub(self.whole) & (N - 1);
        let next = index.wrapping_sub(1) & (N - 1);
        history[index] + self.fraction * (history[next] - history[index])
    }
}

#[derive(Clone, Copy)]
struct Speaker {
    angle: f32,
    near: f32,
    far_low: f32,
    far_high: f32,
    shadow_hz: f32,
    pinna_seconds: f32,
    pinna_mix: f32,
}

// Generic horizontal binaural model. The head splits interaural delay and
// head shadow from short outer-ear reflections that distinguish side and rear.
// Positions are parameterized rather than taken from a listener's measured HRTF.
const SPEAKERS: [Speaker; 3] = [
    Speaker {
        angle: 30.0,
        near: 1.0,
        far_low: 0.34,
        far_high: 0.16,
        shadow_hz: 1_800.0,
        pinna_seconds: 0.0,
        pinna_mix: 0.0,
    },
    Speaker {
        angle: 90.0,
        near: 0.78,
        far_low: 0.36,
        far_high: 0.065,
        shadow_hz: 1_350.0,
        pinna_seconds: 0.000_079,
        pinna_mix: 0.14,
    },
    Speaker {
        angle: 145.0,
        near: 0.68,
        far_low: 0.30,
        far_high: 0.105,
        shadow_hz: 1_150.0,
        pinna_seconds: 0.000_109,
        pinna_mix: 0.21,
    },
];

/// The direct ear paths run on the input timeline. Only cross-ear and quiet
/// reflection cues read history, with no extra audio blocks or lookahead.
pub struct Dsp {
    history: [[f32; HISTORY]; MAX_CHANNELS],
    shadow: [f32; MAX_CHANNELS],
    shelf: [f32; 2],
    cursor: usize,
    channels: usize,
    delay: [Tap; 3],
    pinna: [Tap; 3],
    shadow_alpha: [f32; 3],
    shelf_alpha: f32,
    mix: f32,
    mix_step: f32,
    // Stereo/mono -> 7.1 upmix, ambience and 4DX-style impact state.
    ambience: [[f32; AMBIENCE]; 2],
    ambience_cursor: usize,
    side_delay: [Tap; 2],
    rear_delay: [Tap; 2],
    air_delay: [Tap; 2],
    bass_alpha: f32,
    air_alpha: f32,
    rear_alpha: f32,
    impact_fast_alpha: f32,
    impact_slow_alpha: f32,
    swell_decay: f32,
    bass: f32,
    probe_low: f32,
    air_low: f32,
    rear_low: [f32; 2],
    impact_fast: f32,
    impact_slow: f32,
    swell: f32,
    presence_alpha: f32,
    presence: f32,
    // 8D headphone mode: target, 20 ms ramp, then what each pitch band is doing.
    headphones: bool,
    spatial: f32,
    head_delay: f32,
    split_alpha: [f32; 2],
    split: [[f32; 2]; 2],
    direct: [[f32; HISTORY]; BANDS],
    // Left, right and shared energy per band: enough to tell a direction from a wide sound.
    energy: [[f32; 3]; BANDS],
    ear_low: [[f32; 2]; BANDS],
    energy_alpha: f32,
    level: f32,
    programme: f32,
    programme_decay: f32,
    distance: f32,
    distance_alpha: f32,
}

impl Dsp {
    pub fn new(rate: f32) -> Option<Self> {
        if !(8_000.0..=192_000.0).contains(&rate) {
            return None;
        }
        let alpha = |frequency| {
            let scaled = std::f32::consts::TAU * frequency / rate;
            scaled / (1.0 + scaled)
        };
        Some(Self {
            history: [[0.0; HISTORY]; MAX_CHANNELS],
            shadow: [0.0; MAX_CHANNELS],
            shelf: [0.0; 2],
            cursor: 0,
            channels: 0,
            delay: SPEAKERS.map(|speaker| {
                // Woodworth spherical-head ITD, mirrored for rear azimuths.
                let angle = speaker.angle.min(180.0 - speaker.angle).to_radians();
                Tap::new((0.085 / 343.0) * (angle + angle.sin()), rate)
            }),
            pinna: SPEAKERS.map(|speaker| Tap::new(speaker.pinna_seconds, rate)),
            shadow_alpha: SPEAKERS.map(|speaker| alpha(speaker.shadow_hz)),
            shelf_alpha: alpha(120.0),
            mix: 0.0,
            mix_step: 1.0 / (0.020 * rate),
            ambience: [[0.0; AMBIENCE]; 2],
            ambience_cursor: 0,
            side_delay: [0.0065, 0.0085].map(|seconds| Tap::bounded(seconds, rate, AMBIENCE)),
            rear_delay: [0.013, 0.017].map(|seconds| Tap::bounded(seconds, rate, AMBIENCE)),
            air_delay: [0.021, 0.027].map(|seconds| Tap::bounded(seconds, rate, AMBIENCE)),
            bass_alpha: alpha(110.0),
            air_alpha: alpha(420.0),
            rear_alpha: alpha(3_600.0),
            impact_fast_alpha: alpha(60.0),
            impact_slow_alpha: alpha(1.6),
            swell_decay: 1.0 - 1.0 / (0.14 * rate),
            bass: 0.0,
            probe_low: 0.0,
            air_low: 0.0,
            rear_low: [0.0; 2],
            impact_fast: 0.0,
            impact_slow: 0.0,
            swell: 0.0,
            presence_alpha: alpha(1_800.0),
            presence: 0.0,
            headphones: false,
            spatial: 0.0,
            head_delay: (0.000_65 * rate).min((HISTORY - 2) as f32),
            split_alpha: [alpha(500.0), alpha(2_500.0)],
            split: [[0.0; 2]; 2],
            direct: [[0.0; HISTORY]; BANDS],
            energy: [[0.0; 3]; BANDS],
            ear_low: [[0.0; 2]; BANDS],
            energy_alpha: alpha(7.0),
            level: 0.0,
            programme: 0.0,
            programme_decay: 1.0 - 1.0 / (12.0 * rate),
            distance: 0.0,
            distance_alpha: alpha(1.2),
        })
    }

    pub fn set_headphones(&mut self, on: bool) {
        self.headphones = on;
    }

    pub fn reset(&mut self) {
        self.split = [[0.0; 2]; 2];
        self.direct.fill([0.0; HISTORY]);
        self.energy = [[0.0; 3]; BANDS];
        self.ear_low = [[0.0; 2]; BANDS];
        self.level = 0.0;
        self.programme = 0.0;
        self.distance = 0.0;
        self.history.fill([0.0; HISTORY]);
        self.shadow.fill(0.0);
        self.shelf.fill(0.0);
        self.cursor = 0;
        self.ambience.fill([0.0; AMBIENCE]);
        self.ambience_cursor = 0;
        self.bass = 0.0;
        self.probe_low = 0.0;
        self.air_low = 0.0;
        self.rear_low = [0.0; 2];
        self.impact_fast = 0.0;
        self.impact_slow = 0.0;
        self.swell = 0.0;
        self.presence = 0.0;
    }

    pub fn process(
        &mut self,
        input: &Input,
        output: &mut Output,
        frames: usize,
        channels: usize,
        intensity: f32,
    ) -> bool {
        let layout: &[Position] = match channels {
            1 | 2 => &[],
            4 => &QUAD,
            6 => &SURROUND,
            8 => &SURROUND_BACK,
            _ => return false,
        };
        if frames == 0 || frames > MAX_FRAMES {
            return false;
        }
        if channels != self.channels {
            self.reset();
            self.channels = channels;
        }
        let intensity = if intensity.is_finite() {
            intensity.clamp(0.0, 1.0)
        } else {
            0.0
        };
        if self.mix == 0.0 && intensity == 0.0 && channels <= 2 {
            for ear in 0..2 {
                let source = &input[if channels == 1 { 0 } else { ear }];
                for (destination, sample) in output[ear][..frames].iter_mut().zip(source) {
                    *destination = finite(*sample);
                }
            }
            return true;
        }
        let was_active = self.mix > 0.0 || intensity > 0.0;
        for frame in 0..frames {
            let delta = intensity - self.mix;
            self.mix = if delta.abs() <= self.mix_step {
                intensity
            } else {
                self.mix + delta.clamp(-self.mix_step, self.mix_step)
            };
            let enabled = self.mix > 0.0;
            let delta = f32::from(u8::from(self.headphones)) - self.spatial;
            self.spatial += delta.clamp(-self.mix_step, self.mix_step);
            let (dry, wet) = match channels {
                1 if enabled => {
                    let mono = finite(input[0][frame]);
                    self.stereo(mono, mono)
                }
                1 => {
                    let mono = finite(input[0][frame]);
                    ([mono; 2], [0.0; 2])
                }
                2 if enabled => self.stereo(finite(input[0][frame]), finite(input[1][frame])),
                2 => ([finite(input[0][frame]), finite(input[1][frame])], [0.0; 2]),
                _ => self.multichannel(input, frame, layout, enabled),
            };
            if !enabled {
                output[0][frame] = dry[0];
                output[1][frame] = dry[1];
                continue;
            }
            self.cursor = (self.cursor + 1) & (HISTORY - 1);
            for ear in 0..2 {
                self.shelf[ear] += self.shelf_alpha * (wet[ear] - self.shelf[ear]);
                let enhanced = soft_limit(wet[ear] + LOW_SHELF_GAIN * (1.0 - 0.6 * self.spatial) * self.shelf[ear]);
                output[ear][frame] = (1.0 - self.mix) * dry[ear] + self.mix * enhanced;
            }
        }
        if self.mix == 0.0 && was_active {
            self.reset();
        }
        for filter in self
            .shadow
            .iter_mut()
            .chain(&mut self.shelf)
            .chain(self.energy.iter_mut().flatten())
            .chain(self.ear_low.iter_mut().flatten())
            .chain(self.split.iter_mut().flatten())
        {
            if filter.abs() < 1.0e-20 {
                *filter = 0.0;
            }
        }
        true
    }

    /// Upmix a stereo or mono source to a 7.1 bed (FL, FR, FC, LFE, BL, BR, SL, SR),
    /// then virtualize every speaker binaurally. Center, bass body, decorrelated
    /// side/rear ambience and an impact swell give the "surround + 4D" feel.
    fn stereo(&mut self, left: f32, right: f32) -> ([f32; 2], [f32; 2]) {
        let (left, right) = (clean(left), clean(right));
        let mid = (left + right) * 0.5;
        let side = (left - right) * 0.5;
        self.bass += self.bass_alpha * (mid - self.bass);
        self.air_low += self.air_alpha * (mid - self.air_low);
        let air = mid - self.air_low;
        // With 8D on, only what has no direction of its own is left for the side and rear speakers.
        let (placed, wide) = if self.spatial > 0.0 { self.place(left, right) } else { ([0.0; 2], [0.0; 2]) };
        let from = |plain: f32, spread: f32| plain + self.spatial * (spread - plain);
        // A far voice reaches the listener by the room as well, without its highs.
        let echo = 0.5 * (self.split[1][0] + self.split[1][1]) - self.air_low;
        let at = self.ambience_cursor;
        self.ambience[0][at] = from(side, 0.5 * (wide[0] - wide[1]));
        self.ambience[1][at] = from(air, 1.8 * self.distance * echo);
        let side_left = self.side_delay[0].read(&self.ambience[0], at);
        let side_right = self.side_delay[1].read(&self.ambience[0], at);
        let rear_left = self.rear_delay[0].read(&self.ambience[0], at)
            + 0.45 * self.air_delay[0].read(&self.ambience[1], at);
        let rear_right = self.rear_delay[1].read(&self.ambience[0], at)
            + 0.45 * self.air_delay[1].read(&self.ambience[1], at);
        self.ambience_cursor = (at + 1) & (AMBIENCE - 1);
        self.rear_low[0] += self.rear_alpha * (rear_left - self.rear_low[0]);
        self.rear_low[1] += self.rear_alpha * (rear_right - self.rear_low[1]);
        let bed = [
            from(left - 0.35 * mid, 0.9 * wide[0]),
            from(right - 0.35 * mid, 0.9 * wide[1]),
            0.62 * (1.0 - self.spatial) * mid,
            0.6 * self.bass,
            0.48 * self.rear_low[0],
            -0.48 * self.rear_low[1],
            0.42 * side_left + 0.25 * air * (1.0 - self.spatial),
            -0.42 * side_right + 0.25 * air * (1.0 - self.spatial),
        ];
        let (_, mut wet) = self.bed(&bed, &SURROUND_BACK, true, mid);
        for ear in 0..2 {
            wet[ear] += self.spatial * (1.25 * placed[ear] + 0.95 * self.bass);
        }
        ([left, right], wet)
    }

    /// 8D headphones: every pitch band is heard from where the mix puts it and stays there.
    /// Loudness in each channel gives the direction; a quiet or echoing sound is moved away.
    /// Returns the two ears, and the wide remainder that has no direction.
    fn place(&mut self, left: f32, right: f32) -> ([f32; 2], [f32; 2]) {
        let mut below = [self.bass; 2];
        let (mut ears, mut wide) = ([0.0; 2], [0.0; 2]);
        let (mut whole, mut spread) = (1.0e-9, 0.0);
        for band in 0..BANDS {
            let pair: [f32; 2] = std::array::from_fn(|side| {
                let sample = [left, right][side];
                if band == BANDS - 1 {
                    return sample - below[side];
                }
                let low = &mut self.split[band][side];
                *low += self.split_alpha[band] * (sample - *low);
                let value = *low - below[side];
                below[side] = *low;
                value
            });
            let now = [pair[0] * pair[0], pair[1] * pair[1], pair[0] * pair[1]];
            for (kept, value) in self.energy[band].iter_mut().zip(now) {
                *kept += self.energy_alpha * (value - *kept);
            }
            let [l, r, shared] = self.energy[band];
            let total = l + r + 1.0e-12;
            let gain = [l, r].map(|value| ((value + 0.5e-12) / total).sqrt());
            let source = gain[0] * pair[0] + gain[1] * pair[1];
            for side in 0..2 {
                wide[side] += pair[side] - gain[side] * source;
            }
            whole += total;
            spread += (total - (gain[0] * gain[0] * l + gain[1] * gain[1] * r + 2.0 * gain[0] * gain[1] * shared)).max(0.0);
            // -1 is hard left, 0 is straight ahead, 1 is hard right.
            let turn = gain[1].atan2(gain[0]) / std::f32::consts::FRAC_PI_4 - 1.0;
            self.direct[band][self.cursor] = source;
            for (ear, out) in ears.iter_mut().enumerate() {
                let far = if ear == 0 { turn } else { -turn }.max(0.0);
                let near = if ear == 0 { -turn } else { turn }.max(0.0);
                let value = Tap::new(far * self.head_delay, 1.0).read(&self.direct[band], self.cursor);
                let low = &mut self.ear_low[band][ear];
                *low += self.shadow_alpha[0] * (value - *low);
                let bright = (1.0 - 0.65 * far) * (1.0 - 0.75 * self.distance);
                *out += (CENTER + 0.293 * near) * (1.0 - 0.62 * far) * (*low + bright * (value - *low));
            }
        }
        self.level += self.energy_alpha * (whole - self.level);
        self.programme = (self.programme * self.programme_decay).max(self.level);
        let quiet = (1.0 - 2.2 * (self.level / (self.programme + 1.0e-9)).sqrt()).max(0.0);
        let far = (0.75 * quiet + 1.2 * spread / whole).min(1.0);
        self.distance += self.distance_alpha * (far - self.distance);
        let gain = 1.0 - 0.3 * self.distance;
        (ears.map(|ear| ear * gain), wide)
    }

    fn multichannel(
        &mut self,
        input: &Input,
        frame: usize,
        layout: &[Position],
        enabled: bool,
    ) -> ([f32; 2], [f32; 2]) {
        let mut bed = [0.0; MAX_CHANNELS];
        for (channel, sample) in bed.iter_mut().enumerate().take(layout.len()) {
            *sample = clean(input[channel][frame]);
        }
        let probe = 0.5 * (bed[0] + bed[1]);
        self.bed(&bed, layout, enabled, probe)
    }

    /// Track low-frequency hits. A hit raises `swell`, which briefly pushes the
    /// bass and surround layers forward, like a seat kick in a 4D cinema.
    fn track_impact(&mut self, probe: f32) {
        self.probe_low += self.bass_alpha * (probe - self.probe_low);
        let level = self.probe_low.abs();
        self.impact_fast += self.impact_fast_alpha * (level - self.impact_fast);
        self.impact_slow += self.impact_slow_alpha * (level - self.impact_slow);
        let hit = (self.impact_fast - 1.4 * self.impact_slow - 0.015).max(0.0);
        self.swell = (self.swell * self.swell_decay).max((hit * 7.0).min(1.0));
    }

    fn bed(
        &mut self,
        samples: &[f32; MAX_CHANNELS],
        layout: &[Position],
        enabled: bool,
        probe: f32,
    ) -> ([f32; 2], [f32; 2]) {
        if enabled {
            self.track_impact(probe);
        }
        let punch = 1.0 + 1.2 * self.swell;
        let air = 1.0 + 0.45 * self.swell;
        let mut dry = [0.0; 2];
        let mut wet = [0.0; 2];
        for (channel, position) in layout.iter().enumerate() {
            let sample = clean(samples[channel]);
            match *position {
                Position::Center => {
                    let center = CENTER * sample;
                    // A gentle presence lift above ~1.8 kHz keeps dialogue clear through two drivers.
                    self.presence += self.presence_alpha * (center - self.presence);
                    let clear = center + 0.4 * (center - self.presence);
                    for ear in 0..2 {
                        dry[ear] += center;
                        wet[ear] += clear;
                    }
                }
                Position::Lfe => {
                    // Restrict the effects-path LFE to the low band.
                    if enabled {
                        self.shadow[channel] += self.shelf_alpha * (sample - self.shadow[channel]);
                    }
                    for ear in 0..2 {
                        dry[ear] += 0.35 * sample;
                        wet[ear] += 0.35 * punch * self.shadow[channel];
                    }
                }
                position => {
                    let (ear, band, downmix, gain) = match position {
                        Position::Front(ear) => (ear, 0, 1.0, 1.0),
                        Position::Side(ear) => (ear, 1, CENTER, air),
                        Position::Rear(ear) => (ear, 2, 0.50, air),
                        _ => unreachable!(),
                    };
                    dry[ear] += downmix * sample;
                    if enabled {
                        let (near, far) = self.render_speaker(channel, band, sample);
                        wet[ear] += gain * near;
                        wet[1 - ear] += gain * far;
                    }
                }
            }
        }
        (
            [soft_limit(dry[0]), soft_limit(dry[1])],
            [wet[0] * MAKEUP, wet[1] * MAKEUP],
        )
    }

    fn render_speaker(&mut self, channel: usize, band: usize, value: f32) -> (f32, f32) {
        let history = &mut self.history[channel];
        history[self.cursor] = value;
        let delayed = self.delay[band].read(history, self.cursor);
        let reflected = self.pinna[band].read(history, self.cursor);
        let shadow = &mut self.shadow[channel];
        *shadow += self.shadow_alpha[band] * (delayed - *shadow);
        let speaker = SPEAKERS[band];
        let near = speaker.near * (value + speaker.pinna_mix * (reflected - value));
        let far = speaker.far_low * *shadow + speaker.far_high * (delayed - *shadow);
        (near, far)
    }
}

fn clean(value: f32) -> f32 {
    finite(value).clamp(-4.0, 4.0)
}

fn finite(value: f32) -> f32 {
    if value.is_finite() {
        value
    } else {
        0.0
    }
}

fn soft_limit(value: f32) -> f32 {
    let level = value.abs();
    if level <= 0.9 {
        value
    } else {
        let over = level - 0.9;
        (0.9 + 0.1 * over / (0.1 + over)).copysign(value)
    }
}

#[cfg(target_arch = "wasm32")]
mod abi;

#[cfg(test)]
#[path = "../../../test/quantum-audio/dsp.rs"]
mod tests;

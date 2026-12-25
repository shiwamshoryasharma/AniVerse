use super::*;

const RATE: f32 = 48_000.0;
const SILENT: Input = [[0.0; MAX_FRAMES]; MAX_CHANNELS];
fn warm(dsp: &mut Dsp, output: &mut Output, channels: usize) {
    for _ in 0..16 {
        assert!(dsp.process(&SILENT, output, MAX_FRAMES, channels, 1.0));
    }
}

#[test]
fn bypass_is_exact_for_stereo_and_accepts_variable_block_lengths() {
    let mut dsp = Dsp::new(RATE).unwrap();
    let mut input = SILENT;
    let mut output = [[0.0; MAX_FRAMES]; 2];
    for i in 0..MAX_FRAMES {
        input[0][i] = -0.5 + i as f32 * 0.008;
        input[1][i] = 0.5 - i as f32 * 0.006;
    }
    input[0][32] = 5.0;
    input[1][32] = -6.0;
    assert!(dsp.process(&input, &mut output, 73, 2, 0.0));
    assert_eq!(&input[0][..73], &output[0][..73]);
    assert_eq!(&input[1][..73], &output[1][..73]);
}

#[test]
fn low_shelf_is_bounded_and_transition_returns_to_exact_bypass() {
    let mut dsp = Dsp::new(RATE).unwrap();
    let input = [[0.1; MAX_FRAMES]; MAX_CHANNELS];
    let mut output = [[0.0; MAX_FRAMES]; 2];
    assert!(dsp.process(&input, &mut output, MAX_FRAMES, 2, 1.0));
    assert!(output[0][0] < 0.1001, "opening sample should ramp from dry");
    for _ in 0..32 {
        assert!(dsp.process(&input, &mut output, MAX_FRAMES, 2, 1.0));
    }
    // A centered DC signal gets upmixed, bass-enhanced and made up in level,
    // so it is never quieter than the dry signal and stays bounded.
    assert!((0.105..=0.30).contains(&output[0][0]), "{}", output[0][0]);
    assert!(output[0].iter().zip(output[1]).all(|(left, right)| (left - right).abs() < 1.0e-6));
    assert!(dsp.process(&input, &mut output, MAX_FRAMES, 2, 0.0));
    assert!(output[0][0] > 0.105);
    for _ in 0..16 {
        assert!(dsp.process(&input, &mut output, MAX_FRAMES, 2, 0.0));
    }
    assert_eq!(output, [input[0], input[1]]);
}

#[test]
fn stereo_left_impulse_reaches_other_ear_later_with_center_unchanged() {
    let mut dsp = Dsp::new(RATE).unwrap();
    let mut input = SILENT;
    let mut output = [[0.0; MAX_FRAMES]; 2];
    warm(&mut dsp, &mut output, 2);
    input[0][0] = 0.25;
    assert!(dsp.process(&input, &mut output, MAX_FRAMES, 2, 1.0));
    assert!(output[0][0] > 2.0 * output[1][0].abs());
    assert!(output[1][5..32].iter().any(|sample| sample.abs() > 0.001));
    let mono = [[0.12; MAX_FRAMES]; MAX_CHANNELS];
    for _ in 0..32 {
        assert!(dsp.process(&mono, &mut output, MAX_FRAMES, 2, 1.0));
    }
    assert!(output[0]
        .iter()
        .zip(output[1])
        .all(|(left, right)| (left - right).abs() < 0.000001));
}

#[test]
fn standard_multichannel_center_and_surround_keep_their_positions() {
    for channels in [4, 6, 8] {
        let mut dsp = Dsp::new(RATE).unwrap();
        let mut input = SILENT;
        let mut output = [[0.0; MAX_FRAMES]; 2];
        warm(&mut dsp, &mut output, channels);
        if channels >= 6 {
            input[2][0] = 0.4;
            assert!(dsp.process(&input, &mut output, MAX_FRAMES, channels, 1.0));
            assert_eq!(output[0], output[1]);
            assert!(output[0][0] > 0.25);
        }
        input = SILENT;
        input[if channels == 4 { 2 } else { 4 }][0] = 0.4;
        assert!(dsp.process(&input, &mut output, MAX_FRAMES, channels, 1.0));
        assert!(output[0][0] > 0.2 && output[0][0] > 5.0 * output[1][0].abs());
        assert!(output[1][10..45].iter().any(|sample| *sample > 0.004));
    }
}

#[test]
fn rejects_unsupported_formats_and_contains_nonfinite_and_peak_input() {
    assert!(Dsp::new(f32::NAN).is_none());
    assert!(Dsp::new(999_000.0).is_none());
    let mut dsp = Dsp::new(192_000.0).unwrap();
    let mut output = [[0.0; MAX_FRAMES]; 2];
    assert!(!dsp.process(&SILENT, &mut output, MAX_FRAMES + 1, 2, 0.0));
    assert!(!dsp.process(&SILENT, &mut output, MAX_FRAMES, 7, 0.0));
    let mut input = [[1.0; MAX_FRAMES]; MAX_CHANNELS];
    input[0][0] = f32::NAN;
    input[1][0] = f32::INFINITY;
    warm(&mut dsp, &mut output, 8);
    assert!(dsp.process(&input, &mut output, MAX_FRAMES, 8, 1.0));
    assert!(output
        .iter()
        .flatten()
        .all(|value| value.is_finite() && value.abs() <= 1.0));
}

#[test]
fn front_path_adds_no_delay_and_reset_discards_crossfeed_history() {
    let mut dsp = Dsp::new(RATE).unwrap();
    let mut output = [[0.0; MAX_FRAMES]; 2];
    warm(&mut dsp, &mut output, 6);
    let mut input = SILENT;
    input[0][37] = 0.35;
    input[0][MAX_FRAMES - 2] = 0.3;
    assert!(dsp.process(&input, &mut output, MAX_FRAMES, 6, 1.0));
    assert!(output
        .iter()
        .all(|channel| channel[..37].iter().all(|sample| *sample == 0.0)));
    assert!(output[0][37] > 0.34);
    assert_eq!(output[1][37], 0.0);
    dsp.reset();
    assert!(dsp.process(&SILENT, &mut output, MAX_FRAMES, 6, 1.0));
    assert_eq!(output, [[0.0; MAX_FRAMES]; 2]);
}

#[test]
fn conventional_seven_point_one_places_lateral_pairs_at_distinct_angles() {
    let mut first_far_frames = [0; 3];
    for (index, left_channel) in [0, 4, 6].into_iter().enumerate() {
        let left = surround_impulse(left_channel);
        let right = surround_impulse(left_channel + 1);
        assert_eq!(left[0], right[1]);
        assert_eq!(left[1], right[0]);
        assert!(left[0][0] > 0.1, "each near ear has a direct path");
        assert_eq!(left[1][0], 0.0);
        first_far_frames[index] = left[1]
            .iter()
            .position(|sample| sample.abs() > 0.0001)
            .unwrap();
    }
    let [front, rear, side] = first_far_frames;
    assert!((11..=13).contains(&front));
    assert!((13..=15).contains(&rear));
    assert!((29..=32).contains(&side));
    assert!(front < rear && rear < side);
}

#[test]
fn rear_and_side_channels_have_distinct_near_ear_spectral_cues() {
    fn magnitude(response: &[f32], hz: f32) -> f32 {
        let (real, imaginary) =
            response
                .iter()
                .enumerate()
                .fold((0.0, 0.0), |(real, imaginary), (frame, sample)| {
                    let phase = std::f32::consts::TAU * hz * frame as f32 / RATE;
                    let (sin, cos) = phase.sin_cos();
                    (real + sample * cos, imaginary + sample * sin)
                });
        real.hypot(imaginary)
    }

    let rear = surround_impulse(4);
    let side = surround_impulse(6);
    let rear_high_ratio = magnitude(&rear[0], 4_500.0) / magnitude(&rear[0], 1_200.0);
    let side_high_ratio = magnitude(&side[0], 4_500.0) / magnitude(&side[0], 1_200.0);
    assert!(rear_high_ratio < 0.88 * side_high_ratio);
}

fn surround_impulse(channel: usize) -> Output {
    let mut dsp = Dsp::new(RATE).unwrap();
    let mut input = SILENT;
    let mut output = [[0.0; MAX_FRAMES]; 2];
    warm(&mut dsp, &mut output, 8);
    input[channel][0] = 0.22;
    assert!(dsp.process(&input, &mut output, MAX_FRAMES, 8, 1.0));
    output
}

#[test]
fn stereo_side_content_feeds_delayed_surround_and_rear_speakers() {
    let mut dsp = Dsp::new(RATE).unwrap();
    let mut input = SILENT;
    let mut output = [[0.0; MAX_FRAMES]; 2];
    warm(&mut dsp, &mut output, 2);
    input[0][0] = 0.24;
    input[1][0] = -0.24;
    assert!(dsp.process(&input, &mut output, MAX_FRAMES, 2, 1.0));
    assert!(output[0][0] > 0.23, "front difference stays immediate");
    // Side and rear speakers answer later, so a tail follows the click.
    let tail: f32 = (0..3)
        .flat_map(|_| {
            assert!(dsp.process(&SILENT, &mut output, MAX_FRAMES, 2, 1.0));
            output[0].iter().chain(output[1].iter()).map(|v| v.abs()).collect::<Vec<_>>()
        })
        .sum();
    assert!(tail > 0.05, "surround tail {tail}");
    dsp.reset();
    assert!(dsp.process(&SILENT, &mut output, MAX_FRAMES, 2, 1.0));
    assert_eq!(output, [[0.0; MAX_FRAMES]; 2]);
}

fn rms(plane: &[f32]) -> f32 {
    (plane.iter().map(|v| v * v).sum::<f32>() / plane.len() as f32).sqrt()
}

fn tone(hz: f32, phase: f32, frame: usize) -> f32 {
    (std::f32::consts::TAU * hz * frame as f32 / RATE + phase).sin()
}

#[test]
fn enabling_the_effect_is_never_quieter_and_keeps_a_mono_center_centered() {
    for channels in [1usize, 2] {
        let mut dsp = Dsp::new(RATE).unwrap();
        let mut output = [[0.0; MAX_FRAMES]; 2];
        let (mut dry, mut wet) = (0.0, 0.0);
        let mut block = 0;
        for _ in 0..200 {
            let mut input = SILENT;
            for i in 0..MAX_FRAMES {
                let n = block * MAX_FRAMES + i;
                // Speech-band center plus a wide, uncorrelated ambience.
                input[0][i] = 0.2 * tone(440.0, 0.0, n) + 0.08 * tone(2_300.0, 0.0, n);
                input[1][i] = if channels == 1 { 0.0 } else { 0.2 * tone(440.0, 0.0, n) - 0.08 * tone(2_300.0, 0.0, n) };
            }
            assert!(dsp.process(&input, &mut output, MAX_FRAMES, channels, 1.0));
            if block >= 100 {
                dry += rms(&input[0]);
                wet += rms(&output[0]) .max(rms(&output[1]));
            }
            block += 1;
        }
        assert!(wet >= 0.98 * dry, "channels {channels}: wet {wet} dry {dry}");
        assert!(wet <= 2.2 * dry, "channels {channels}: wet {wet} dry {dry}");
    }
}

#[test]
fn bass_hits_swell_the_low_end_more_than_steady_bass() {
    let mut dsp = Dsp::new(RATE).unwrap();
    let mut output = [[0.0; MAX_FRAMES]; 2];
    let run = |dsp: &mut Dsp, output: &mut Output, amplitude: f32, start: usize, blocks: usize| {
        for block in start..start + blocks {
            let mut input = SILENT;
            for i in 0..MAX_FRAMES {
                let v = amplitude * tone(60.0, 0.0, block * MAX_FRAMES + i);
                input[0][i] = v;
                input[1][i] = v;
            }
            assert!(dsp.process(&input, output, MAX_FRAMES, 2, 1.0));
            assert!(rms(&output[0]) > 0.0);
        }
    };
    run(&mut dsp, &mut output, 0.2, 0, 400);
    assert!(dsp.swell < 0.02, "steady bass must not keep swelling: {}", dsp.swell);
    // A sudden 10 dB louder low-frequency hit raises the impact swell, which
    // then decays so the effect stays a punch rather than a level change.
    run(&mut dsp, &mut output, 0.6, 400, 2);
    assert!(dsp.swell > 0.1, "kick should raise the swell: {}", dsp.swell);
    run(&mut dsp, &mut output, 0.6, 402, 400);
    assert!(dsp.swell < 0.02, "swell must decay: {}", dsp.swell);
}

#[test]
fn changing_render_block_lengths_preserves_the_sample_timeline() {
    assert!(std::mem::size_of::<Dsp>() <= 24 * 1024);
    let mut input = SILENT;
    for (channel, plane) in input.iter_mut().enumerate() {
        for (frame, sample) in plane.iter_mut().enumerate() {
            *sample = ((frame * 17 + channel * 37) as f32 * 0.031).sin() * 0.12;
        }
    }

    for channels in [1, 2, 4, 6, 8] {
        let mut continuous = Dsp::new(RATE).unwrap();
        let mut split = Dsp::new(RATE).unwrap();
        let mut expected = [[0.0; MAX_FRAMES]; 2];
        let mut chunk = [[0.0; MAX_FRAMES]; 2];
        warm(&mut continuous, &mut expected, channels);
        warm(&mut split, &mut chunk, channels);
        assert!(continuous.process(&input, &mut expected, MAX_FRAMES, channels, 0.6));

        let mut offset = 0;
        for frames in [23, 41, 64] {
            let mut piece = SILENT;
            for channel in 0..channels {
                piece[channel][..frames].copy_from_slice(&input[channel][offset..offset + frames]);
            }
            assert!(split.process(&piece, &mut chunk, frames, channels, 0.6));
            for ear in 0..2 {
                assert_eq!(
                    &chunk[ear][..frames],
                    &expected[ear][offset..offset + frames]
                );
            }
            offset += frames;
        }
    }
}

/// Plays `source(frame) -> [left, right]` and returns both ears for the asked seconds.
fn listen(headphones: bool, seconds: usize, source: impl Fn(usize) -> [f32; 2]) -> [Vec<f32>; 2] {
    let mut dsp = Dsp::new(RATE).unwrap();
    dsp.set_headphones(headphones);
    let (mut output, mut input, mut ears) = ([[0.0; MAX_FRAMES]; 2], SILENT, [Vec::new(), Vec::new()]);
    for block in 0..seconds * 375 {
        for i in 0..MAX_FRAMES {
            [input[0][i], input[1][i]] = source(block * MAX_FRAMES + i);
        }
        assert!(dsp.process(&input, &mut output, MAX_FRAMES, 2, 1.0));
        assert!(output.iter().flatten().all(|v| v.is_finite() && v.abs() <= 1.0));
        for ear in 0..2 {
            ears[ear].extend_from_slice(&output[ear]);
        }
    }
    ears
}

/// Loudness of one pitch in a stretch of sound.
fn pitch(sound: &[f32], hz: f32) -> f32 {
    let (c, s) = sound.iter().enumerate().fold((0.0f64, 0.0f64), |(c, s), (i, v)| {
        let phase = std::f64::consts::TAU * f64::from(hz) * i as f64 / f64::from(RATE);
        (c + f64::from(*v) * phase.cos(), s + f64::from(*v) * phase.sin())
    });
    (2.0 * c.hypot(s) / sound.len() as f64) as f32
}

#[test]
fn sound_stays_where_the_mix_puts_it_and_never_circles() {
    let second = RATE as usize;
    for headphones in [false, true] {
        for (gains, side) in [([1.0, 1.0], 0), ([1.0, 0.0], -1), ([0.0, 1.0], 1), ([1.0, 0.45], -1)] {
            let ears = listen(headphones, 12, |n| gains.map(|gain| gain * 0.2 * tone(900.0, 0.0, n)));
            let balance: Vec<f32> = (1..12).map(|at| {
                let part = at * second..(at + 1) * second;
                rms(&ears[0][part.clone()]) / rms(&ears[1][part])
            }).collect();
            let (low, high) = balance.iter().fold((f32::MAX, f32::MIN), |(lo, hi), v| (lo.min(*v), hi.max(*v)));
            assert!(high / low < 1.02, "headphones {headphones}, {gains:?} moved: {balance:?}");
            match side {
                0 => assert!((balance[0] - 1.0).abs() < if headphones { 0.01 } else { 0.1 }, "a voice in front is in front: {balance:?}"),
                -1 => assert!(balance[0] > 1.25, "left stays left: {balance:?}"),
                _ => assert!(balance[0] < 0.8, "right stays right: {balance:?}"),
            }
        }
    }
}

#[test]
fn headphone_mode_gives_each_pitch_its_own_direction() {
    let ears = listen(true, 3, |n| [0.2 * tone(300.0, 0.0, n), 0.2 * tone(6_000.0, 0.0, n)]);
    let [left, right] = ears.map(|ear| ear[RATE as usize..].to_vec());
    assert!(pitch(&left, 300.0) > 1.5 * pitch(&right, 300.0), "the low voice is on the left");
    assert!(pitch(&right, 6_000.0) > 3.0 * pitch(&left, 6_000.0), "the high effect is on the right");
}

#[test]
fn headphone_mode_moves_a_quiet_voice_away() {
    // The same voice, close and then far off: quieter, and duller than the drop in level explains.
    let second = RATE as usize;
    let ears = listen(true, 8, |n| {
        let gain = if n < 4 * second { 0.25 } else { 0.03 };
        [gain * (tone(700.0, 0.0, n) + 0.5 * tone(5_000.0, 0.0, n)); 2]
    });
    let shine = |from: usize| {
        let part = &ears[0][from * second..(from + 1) * second];
        pitch(part, 5_000.0) / pitch(part, 700.0)
    };
    let (close, away) = (shine(2), shine(6));
    assert!(away < 0.8 * close, "close {close}, away {away}");
}

#[test]
fn headphone_mode_keeps_the_voice_level_and_a_light_centred_bass() {
    let dry = 0.2 * CENTER;
    let last = |headphones, hz| listen(headphones, 3, |n| [0.2 * tone(hz, 0.0, n); 2]).map(|ear| rms(&ear[2 * RATE as usize..]));
    let [voice, _] = last(true, 1_000.0);
    assert!((0.9 * dry..2.2 * dry).contains(&voice), "voice {voice}, dry {dry}");
    let ([left, right], [plain, _]) = (last(true, 50.0), last(false, 50.0));
    assert!((left / right - 1.0).abs() < 0.02, "bass moved: {left} {right}");
    assert!(left < 0.95 * plain && left > 0.8 * dry, "bass {left}, surround {plain}, dry {dry}");
}

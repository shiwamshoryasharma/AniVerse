use super::{invalid, publish, RpcError};
use serde::Deserialize;
use serde_json::json;
use std::{
    fs::File,
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write},
    net::{IpAddr, Ipv4Addr, TcpListener, TcpStream},
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    thread,
    time::{Duration, Instant},
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Share {
    address: Ipv4Addr,
    netmask: Ipv4Addr,
    token: String,
    file: PathBuf,
    live: bool,
}

pub(super) fn run() -> Result<(), RpcError> {
    let mut line = Vec::new();
    io::stdin()
        .lock()
        .take(32_769)
        .read_until(b'\n', &mut line)
        .map_err(|_| invalid("Could not read the VLC stream request."))?;
    let share: Share =
        serde_json::from_slice(&line).map_err(|_| invalid("The VLC stream request is invalid."))?;
    let mask = u32::from(share.netmask);
    let prefix = mask.leading_ones();
    if line.len() > 32_768
        || !share.address.is_private()
        || prefix < 8
        || mask != u32::MAX << (32 - prefix)
        || !share.file.is_absolute()
        || share.token.len() != 48
        || !share.token.bytes().all(|byte| byte.is_ascii_hexdigit())
        || media_type(&share).is_none()
        || !File::open(&share.file)
            .is_ok_and(|file| file.metadata().is_ok_and(|m| m.is_file() && m.len() > 0))
    {
        return Err(invalid(
            "Choose an available private IPv4 adapter and a supported video.",
        ));
    }
    let listener = TcpListener::bind((share.address, 0))
        .map_err(|_| invalid("Could not listen on the selected network adapter."))?;
    let port = listener
        .local_addr()
        .map_err(|_| invalid("Could not start the VLC listener."))?
        .port();
    thread::spawn(|| {
        // Electron owns this process and keeps its input open for the life of the share.
        let _ = io::stdin().read(&mut [0]);
        std::process::exit(0);
    });
    publish(json!({ "port": port }));
    let subnet = u32::from(share.address) & mask;
    let share = Arc::new(share);
    let clients = Arc::new(AtomicUsize::new(0));
    for stream in listener.incoming().flatten() {
        if !stream
            .peer_addr()
            .is_ok_and(|peer| matches!(peer.ip(), IpAddr::V4(ip) if u32::from(ip) & mask == subnet))
        {
            continue;
        }
        if clients.load(Ordering::Relaxed) >= 12 {
            continue;
        }
        let share = Arc::clone(&share);
        let clients = Arc::clone(&clients);
        let worker_count = Arc::clone(&clients);
        clients.fetch_add(1, Ordering::Relaxed);
        if thread::Builder::new()
            .spawn(move || {
                let _ = serve(stream, &share);
                worker_count.fetch_sub(1, Ordering::Relaxed);
            })
            .is_err()
        {
            clients.fetch_sub(1, Ordering::Relaxed);
        }
    }
    Ok(())
}

fn media_type(share: &Share) -> Option<&'static str> {
    let extension = share.file.extension()?.to_str()?.to_ascii_lowercase();
    if share.live {
        return (extension == "ts").then_some("video/mp2t");
    }
    match extension.as_str() {
        "mp4" | "m4v" => Some("video/mp4"),
        "webm" => Some("video/webm"),
        "mkv" => Some("video/x-matroska"),
        "mov" => Some("video/quicktime"),
        _ => None,
    }
}

fn byte_range(input: &str, size: u64) -> Option<(u64, u64)> {
    let (start, end) = input.strip_prefix("bytes=")?.split_once('-')?;
    let last = size.checked_sub(1)?;
    if start.is_empty() {
        let count = end.parse::<u64>().ok()?;
        return (count > 0).then(|| (size.saturating_sub(count), last));
    }
    let start = start.parse::<u64>().ok()?;
    let end = if end.is_empty() {
        last
    } else {
        end.parse::<u64>().ok()?.min(last)
    };
    (start <= end).then_some((start, end))
}

fn reply(stream: &mut TcpStream, status: &str, headers: &str) -> io::Result<()> {
    write!(stream, "HTTP/1.1 {status}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n{headers}\r\n")
}

fn serve(mut stream: TcpStream, share: &Share) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(3)))?;
    stream.set_write_timeout(Some(Duration::from_secs(10)))?;
    let mut reader = BufReader::new((&stream).take(8192));
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut start = line.split_whitespace();
    let method = start.next().unwrap_or_default();
    let target = format!(
        "/vlc/{}/{}",
        share.token,
        if share.live { "video.ts" } else { "video" }
    );
    if !matches!(method, "GET" | "HEAD") || start.next() != Some(target.as_str()) {
        return reply(&mut stream, "404 Not Found", "Content-Length: 0\r\n");
    }
    let head = method == "HEAD";
    let mut range = None;
    loop {
        line.clear();
        if Instant::now() >= deadline || reader.read_line(&mut line)? == 0 {
            return Ok(());
        }
        if line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("range") {
                range = Some(value.trim().to_owned());
            }
        }
    }
    let mut file = match File::open(&share.file) {
        Ok(file) => file,
        Err(_) => return reply(&mut stream, "404 Not Found", "Content-Length: 0\r\n"),
    };
    let content = format!(
        "Content-Type: {}\r\n",
        media_type(share).unwrap_or("application/octet-stream")
    );
    if share.live {
        reply(&mut stream, "200 OK", &content)?;
        if head {
            return Ok(());
        }
        // Each subscriber opens an independent file handle at byte zero. The OS
        // applies backpressure per socket while the encoder continues writing.
        let mut buffer = [0_u8; 64 * 1024];
        loop {
            let count = file.read(&mut buffer)?;
            if count == 0 {
                thread::sleep(Duration::from_millis(150));
            } else {
                stream.write_all(&buffer[..count])?;
            }
        }
    }
    let size = file.metadata()?.len();
    let (status, first, count, content_range) = if let Some(range) = range {
        let Some((start, end)) = byte_range(&range, size) else {
            return reply(
                &mut stream,
                "416 Range Not Satisfiable",
                &format!("Content-Range: bytes */{size}\r\nContent-Length: 0\r\n"),
            );
        };
        (
            "206 Partial Content",
            start,
            end - start + 1,
            format!("Content-Range: bytes {start}-{end}/{size}\r\n"),
        )
    } else {
        ("200 OK", 0, size, String::new())
    };
    reply(
        &mut stream,
        status,
        &format!("{content}Accept-Ranges: bytes\r\nContent-Length: {count}\r\n{content_range}"),
    )?;
    if !head {
        file.seek(SeekFrom::Start(first))?;
        io::copy(&mut file.take(count), &mut stream)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::byte_range;

    #[test]
    fn file_ranges_are_bounded() {
        assert_eq!(byte_range("bytes=10-120", 100), Some((10, 99)));
        assert_eq!(byte_range("bytes=-20", 100), Some((80, 99)));
        assert_eq!(byte_range("bytes=-0", 100), None);
        assert_eq!(byte_range("bytes=100-", 100), None);
        assert_eq!(byte_range("bytes=10-8", 100), None);
        assert_eq!(byte_range("bytes=0-1,5-7", 100), None);
    }
}

use super::*;

pub async fn clone_repo(url: &str, destination: &Path) -> Result<()> {
    clone_repo_streaming(url, destination, Arc::new(|_| {}), None).await
}

/// Clone while streaming stderr progress lines (carriage-return or newline separated).
pub async fn clone_repo_streaming(
    url: &str,
    destination: &Path,
    on_line: Arc<dyn Fn(String) + Send + Sync>,
    cancel: Option<CancelFlag>,
) -> Result<()> {
    let start = Instant::now();
    let dest_str = destination.to_string_lossy().to_string();
    let mut cmd = command();
    cmd.env("GIT_ALLOW_PROTOCOL", "https:http:ssh:git:file")
        .args(["clone", "--progress", "--", url])
        .arg(destination)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn()?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let mut stdout_bytes = Vec::new();
    let mut stderr_bytes = Vec::new();
    let stdout_fut = async {
        if let Some(mut out) = stdout {
            let _ = out.read_to_end(&mut stdout_bytes).await;
        }
    };
    let mut cancelled = false;
    let stderr_fut = async {
        if let Some(mut err) = stderr {
            let mut chunk = [0u8; 2048];
            let mut pending: Vec<u8> = Vec::new();
            loop {
                if cancel.as_ref().is_some_and(|flag| flag.load(std::sync::atomic::Ordering::Relaxed)) {
                    cancelled = true;
                    let _ = child.kill().await;
                    break;
                }
                let read = match tokio::time::timeout(
                    Duration::from_millis(150),
                    err.read(&mut chunk),
                )
                .await
                {
                    Ok(Ok(0)) => break,
                    Ok(Ok(n)) => n,
                    Ok(Err(_)) => break,
                    Err(_) => continue,
                };
                stderr_bytes.extend_from_slice(&chunk[..read]);
                pending.extend_from_slice(&chunk[..read]);
                while let Some(pos) = pending
                    .iter()
                    .position(|&b| b == b'\r' || b == b'\n')
                {
                    let line_bytes: Vec<u8> = pending.drain(..=pos).collect();
                    let line = String::from_utf8_lossy(&line_bytes);
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        on_line(trimmed.to_string());
                    }
                }
            }
            if !pending.is_empty() {
                let line = String::from_utf8_lossy(&pending);
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    on_line(trimmed.to_string());
                }
            }
        }
    };
    tokio::join!(stdout_fut, stderr_fut);
    let status = child.wait().await?;
    let out = Output {
        status,
        stdout: stdout_bytes,
        stderr: stderr_bytes,
    };
    emit_transcript(
        &["clone", "--progress", "--", url, &dest_str],
        Some(destination),
        &out,
        start.elapsed().as_millis() as u64,
    );
    if cancelled {
        return Err(SvnError::Cancelled);
    }
    checked(out)?;
    Ok(())
}

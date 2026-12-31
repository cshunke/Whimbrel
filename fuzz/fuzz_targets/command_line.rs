#![no_main]

use libfuzzer_sys::fuzz_target;
use whimbrel_core::workspace_fs::split_command_line;

fuzz_target!(|data: &[u8]| {
    if let Ok(text) = std::str::from_utf8(data) {
        let _ = split_command_line(text);
    }
});

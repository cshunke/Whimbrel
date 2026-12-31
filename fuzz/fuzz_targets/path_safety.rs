#![no_main]

use libfuzzer_sys::fuzz_target;
use std::path::Path;
use whimbrel_core::path_safety::{
    escape_svn_target, join_svn_url, percent_decode, safe_wc_join, svn_peg_target,
};

fuzz_target!(|data: &[u8]| {
    if let Ok(text) = std::str::from_utf8(data) {
        let root = Path::new("/workspace");
        let _ = safe_wc_join(root, text);
        let _ = escape_svn_target(text);
        let _ = svn_peg_target(text, Some(42));
        let _ = percent_decode(text);
        let _ = join_svn_url("https://svn.example.com/repos/project/trunk", text);
    }
});

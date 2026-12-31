//! Deterministic parser fuzzing that runs in normal `cargo test`.
//! The cargo-fuzz targets under `fuzz/` do deeper coverage-guided fuzzing;
//! this smoke test keeps malformed input exercise in every CI run without
//! requiring nightly Rust.

use std::path::Path;
use whimbrel_core::path_safety::{
    escape_svn_target, join_svn_url, percent_decode, safe_wc_join, svn_peg_target,
};
use whimbrel_core::workspace_fs::split_command_line;
use whimbrel_core::xml::{
    parse_blame_xml, parse_info_xml, parse_list_xml, parse_log_xml, parse_proplist_xml,
    parse_status_xml, parse_tree_conflict_xml,
};

struct XorShift64(u64);

impl XorShift64 {
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    fn below(&mut self, upper: usize) -> usize {
        (self.next() % upper as u64) as usize
    }
}

fn exercise_all(text: &str) {
    let wc = Path::new("/workspace");
    let _ = parse_info_xml(text);
    let _ = parse_tree_conflict_xml(text);
    let _ = parse_status_xml(text, wc);
    let _ = parse_log_xml(text);
    let _ = parse_list_xml(text);
    let _ = parse_blame_xml(text, text);
    let _ = parse_proplist_xml(text);

    let _ = safe_wc_join(wc, text);
    let _ = escape_svn_target(text);
    let _ = svn_peg_target(text, None);
    let _ = svn_peg_target(text, Some(7));
    let _ = percent_decode(text);
    let _ = join_svn_url("https://svn.example.com/repos/project/trunk", text);
    let _ = split_command_line(text);
}

#[test]
fn parsers_tolerate_deterministic_malformed_inputs() {
    let mut rng = XorShift64(0x9e37_79b9_7f4a_7c15);
    let alphabet: Vec<char> = "<>/='\"&;%\\\n\r\t @:.0123456789abcXYZ-数量_"
        .chars()
        .collect();
    let seeds = [
        "",
        "<?xml version=\"1.0\"?><status>",
        "<log><logentry revision=\"1\"><paths><path action=\"M\">/trunk/a</path></paths>",
        "not xml at all %00 %FF \\\\server\\share .. ../ @",
        "<status><target path=\".\"><entry path=\"..\"><wc-status item=\"conflicted\" /></entry></target></status>",
    ];

    for seed in seeds {
        exercise_all(seed);
    }

    for _ in 0..1500 {
        let len = rng.below(256);
        let mut text = String::with_capacity(len);
        for _ in 0..len {
            text.push(alphabet[rng.below(alphabet.len())]);
        }
        exercise_all(&text);
    }

    // Byte-level mutations of a valid fixture, including invalid UTF-8 bytes.
    let fixture = "<?xml version=\"1.0\"?><log><logentry revision=\"2\"><author>a</author><date>2026-01-01T00:00:00Z</date><msg>m</msg><paths><path action=\"M\" kind=\"file\">/trunk/a.ts</path></paths></logentry></log>";
    let mut bytes = fixture.as_bytes().to_vec();
    for _ in 0..800 {
        let mut mutated = bytes.clone();
        let flips = 1 + rng.below(6);
        for _ in 0..flips {
            if mutated.is_empty() {
                break;
            }
            let idx = rng.below(mutated.len());
            mutated[idx] = (rng.next() & 0xff) as u8;
        }
        if let Ok(text) = std::str::from_utf8(&mutated) {
            exercise_all(text);
        }
        bytes = fixture.as_bytes().to_vec();
    }
}

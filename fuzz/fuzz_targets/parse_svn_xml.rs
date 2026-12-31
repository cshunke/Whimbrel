#![no_main]

use libfuzzer_sys::fuzz_target;
use std::path::Path;
use whimbrel_core::xml::{
    parse_blame_xml, parse_info_xml, parse_list_xml, parse_log_xml, parse_proplist_xml,
    parse_status_xml, parse_tree_conflict_xml,
};

fuzz_target!(|data: &[u8]| {
    if let Ok(xml) = std::str::from_utf8(data) {
        let wc = Path::new("/workspace");
        let _ = parse_info_xml(xml);
        let _ = parse_tree_conflict_xml(xml);
        let _ = parse_status_xml(xml, wc);
        let _ = parse_log_xml(xml);
        let _ = parse_list_xml(xml);
        let _ = parse_blame_xml(xml, xml);
        let _ = parse_proplist_xml(xml);
    }
});

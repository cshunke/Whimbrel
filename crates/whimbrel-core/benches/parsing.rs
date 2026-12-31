use criterion::{criterion_group, criterion_main, Criterion};
use std::hint::black_box;
use std::path::Path;
use whimbrel_core::checks::analyze_text;
use whimbrel_core::path_safety::{escape_svn_target, join_svn_url, percent_decode};
use whimbrel_core::xml::{parse_info_xml, parse_log_xml, parse_status_xml};

fn status_fixture(entries: usize) -> String {
    let mut xml = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<status>\n  <target path=\".\">\n",
    );
    for i in 0..entries {
        xml.push_str(&format!(
            "    <entry path=\"src/module_{i}/file_{i}.ts\">\n      <wc-status item=\"modified\" props=\"none\" revision=\"{}\" />\n    </entry>\n",
            i + 1
        ));
    }
    xml.push_str("  </target>\n</status>");
    xml
}

fn log_fixture(entries: usize) -> String {
    let mut xml = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<log>\n");
    for i in 0..entries {
        xml.push_str(&format!(
            "  <logentry revision=\"{}\">\n    <author>developer</author>\n    <date>2026-01-01T00:00:00.000000Z</date>\n    <msg>Change number {i} in src/module/file.ts</msg>\n    <paths>\n      <path action=\"M\" kind=\"file\">/trunk/src/module/file_{i}.ts</path>\n      <path action=\"A\" kind=\"file\">/trunk/src/module/new_{i}.ts</path>\n    </paths>\n  </logentry>\n",
            i + 1
        ));
    }
    xml.push_str("</log>");
    xml
}

fn info_fixture() -> String {
    r#"<?xml version="1.0" encoding="UTF-8"?>
<info>
  <entry kind="dir" path="." revision="42">
    <url>https://svn.example.com/repos/project/trunk</url>
    <repository>
      <root>https://svn.example.com/repos/project</root>
      <uuid>11111111-2222-3333-4444-555555555555</uuid>
    </repository>
    <commit revision="41">
      <author>developer</author>
      <date>2026-01-01T00:00:00.000000Z</date>
    </commit>
  </entry>
</info>"#
        .to_string()
}

fn source_fixture(lines: usize) -> String {
    let mut text = String::new();
    for i in 0..lines {
        if i == lines / 2 {
            text.push_str("<<<<<<< .mine\nconst merged = true;\n=======\nconst merged = false;\n>>>>>>> .r42\n");
        } else {
            text.push_str(&format!(
                "export function fn_{i}(value: number) {{ return value + {i}; }}\n"
            ));
        }
    }
    text
}

fn svn_xml(c: &mut Criterion) {
    let info = info_fixture();
    let status = status_fixture(200);
    let log = log_fixture(100);
    let wc = Path::new("/workspace");

    let mut group = c.benchmark_group("svn_xml");
    group.bench_function("parse_info_xml", |b| {
        b.iter(|| parse_info_xml(black_box(&info)).unwrap())
    });
    group.bench_function("parse_status_xml_200", |b| {
        b.iter(|| parse_status_xml(black_box(&status), wc).unwrap())
    });
    group.bench_function("parse_log_xml_100", |b| {
        b.iter(|| parse_log_xml(black_box(&log)).unwrap())
    });
    group.finish();
}

fn hygiene(c: &mut Criterion) {
    let source = source_fixture(4_000);
    c.bench_function("checks/analyze_text_4000", |b| {
        b.iter(|| {
            let mut issues = Vec::new();
            analyze_text("src/app.ts", black_box(&source), &mut issues);
            issues.len()
        })
    });
}

fn svn_paths(c: &mut Criterion) {
    let base = "https://svn.example.com/repos/project/trunk/路径 with spaces";
    let rel = "src/components/文件 name.ts";
    let encoded = "src/%E6%96%87%E4%BB%B6%20name.ts";
    let mut group = c.benchmark_group("svn_paths");
    group.bench_function("join_svn_url", |b| {
        b.iter(|| join_svn_url(black_box(base), black_box(rel)))
    });
    group.bench_function("percent_decode", |b| {
        b.iter(|| percent_decode(black_box(encoded)))
    });
    group.bench_function("escape_svn_target", |b| {
        b.iter(|| escape_svn_target(black_box("src/file@2x.ts")))
    });
    group.finish();
}

criterion_group!(benches, svn_xml, hygiene, svn_paths);
criterion_main!(benches);

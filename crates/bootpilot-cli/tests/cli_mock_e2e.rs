use std::process::Command;

#[test]
fn cli_mock_status_and_doctor_emit_valid_json_and_human_output() {
    let bin = env!("CARGO_BIN_EXE_bootpilot");

    let status_json = Command::new(bin)
        .env("BOOTPILOT_MOCK", "1")
        .args(["--json", "status"])
        .output()
        .expect("run bootpilot --json status");
    assert!(
        status_json.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&status_json.stderr)
    );
    let parsed: serde_json::Value =
        serde_json::from_slice(&status_json.stdout).expect("valid JSON from status");
    assert_eq!(parsed["backend_name"], "mock");
    assert_eq!(parsed["is_mock"], true);
    assert!(parsed["entries"].as_array().is_some_and(|a| !a.is_empty()));

    let status_human = Command::new(bin)
        .env("BOOTPILOT_MOCK", "1")
        .arg("status")
        .output()
        .expect("run bootpilot status");
    assert!(status_human.status.success());
    let human_text = String::from_utf8_lossy(&status_human.stdout);
    assert!(
        human_text.contains("BootPilot [mock]") && human_text.contains("Current :"),
        "unexpected output: {human_text}"
    );

    let doctor_json = Command::new(bin)
        .env("BOOTPILOT_MOCK", "1")
        .args(["--json", "doctor"])
        .output()
        .expect("run bootpilot --json doctor");
    assert!(doctor_json.status.success());
    let doctor_parsed: serde_json::Value =
        serde_json::from_slice(&doctor_json.stdout).expect("valid JSON from doctor");
    assert!(doctor_parsed["healthy_count"].as_u64().is_some());
    assert!(doctor_parsed["grub"]["mode"].as_str().is_some());
}

use utl_hybrid_shield_core::{
    GuardState, InferenceRoute, SensitivityLevel, TargetPlatform, sha256_hex,
};

fn main() {
    let mut guard = GuardState::init(TargetPlatform::WebChromeNano);

    // 1. An unsigned sensitive PII field must be blocked
    assert_eq!(
        guard.decide_form_field_route(SensitivityLevel::SensitivePii, 120),
        InferenceRoute::Blocked
    );

    // 2. Cryptographic verification with a 256-bit signature
    let proof = sha256_hex(b"webauthn:device:a19-pro:challenge-2026");
    assert!(guard.verify_crypto_identity(256, &proof));

    // 3. After verification a sensitive PII field may run on-device only
    assert_eq!(
        guard.decide_form_field_route(SensitivityLevel::SensitivePii, 120),
        InferenceRoute::OnDeviceOnly
    );

    // 4. A long generic project description goes to Cloud Fallback
    assert_eq!(
        guard.decide_form_field_route(SensitivityLevel::Public, 5200),
        InferenceRoute::CloudFallback
    );

    println!("[UTL Hybrid AI Shield Core] All cryptographic and routing checks passed.");
    println!("[UTL Proof SHA-256] {proof}");
}

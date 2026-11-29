//! Cryptographic and routing core of UTL Hybrid AI Shield.
//! Provides a hand-written Rust port of the routing table of the Ada/SPARK module `Utl_Shield.Hybrid_Guard` (the port itself is not formally proven),
//! a lightweight SHA-256 computation for the cryptographic form digest, a universal C-ABI / WASM FFI
//! and an optional C-ABI bridge `gnat_ffi` for linking directly against the Ada/SPARK library.

pub const MAX_FIELD_LENGTH: usize = 65_536;
pub const MAX_ON_DEVICE_CHARS: usize = 4_000;
pub const MIN_AUTH_TOKEN_STRENGTH: u16 = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SensitivityLevel {
    Public = 0,
    Contextual = 1,
    SensitivePii = 2,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InferenceRoute {
    Blocked = 0,
    OnDeviceOnly = 1,
    HybridPreferLocal = 2,
    CloudFallback = 3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetPlatform {
    WebChromeNano = 0,
    IosAppleFm = 1,
    AndroidGeminiNano = 2,
    PcDesktop = 3,
    ConsolePlayStation5 = 4,
    ConsoleXbox = 5,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GuardState {
    pub identity_verified: bool,
    pub crypto_strength: u16,
    pub active_platform: TargetPlatform,
    pub offline_mode: bool,
    pub verified_fields: u64,
}

impl GuardState {
    pub fn init(platform: TargetPlatform) -> Self {
        Self {
            identity_verified: false,
            crypto_strength: 0,
            active_platform: platform,
            offline_mode: false,
            verified_fields: 0,
        }
    }

    pub fn verify_crypto_identity(&mut self, token_bits: u16, signature_hex: &str) -> bool {
        let valid_sig = signature_hex.len() >= 64
            && signature_hex.bytes().all(|b| b.is_ascii_hexdigit());
        if token_bits >= MIN_AUTH_TOKEN_STRENGTH && valid_sig {
            self.identity_verified = true;
            self.crypto_strength = token_bits.min(4096);
            true
        } else {
            self.identity_verified = false;
            self.crypto_strength = 0;
            false
        }
    }

    pub fn decide_form_field_route(
        &mut self,
        sensitivity: SensitivityLevel,
        chars: usize,
    ) -> InferenceRoute {
        if sensitivity == SensitivityLevel::SensitivePii && !self.identity_verified {
            return InferenceRoute::Blocked;
        }
        self.verified_fields = self.verified_fields.saturating_add(1);
        if sensitivity == SensitivityLevel::SensitivePii || self.offline_mode {
            InferenceRoute::OnDeviceOnly
        } else if chars <= MAX_ON_DEVICE_CHARS {
            InferenceRoute::HybridPreferLocal
        } else {
            InferenceRoute::CloudFallback
        }
    }
}

/// Pure `std` implementation of SHA-256 for the cryptographic digest of the translated questionnaire.
pub fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let bit_len = (data.len() as u64) * 8;
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([chunk[4 * i], chunk[4 * i + 1], chunk[4 * i + 2], chunk[4 * i + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        for (slot, val) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) {
            *slot = slot.wrapping_add(val);
        }
    }

    let mut out = String::with_capacity(64);
    for word in h {
        out.push_str(&format!("{word:08x}"));
    }
    out
}

/// Universal C-ABI and WebAssembly FFI exports for Unity (PS5/Xbox), Unreal Engine, C/C++ and the browser.
#[cfg(not(feature = "gnat_ffi"))]
pub mod ffi {
    use core::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, AtomicU8, Ordering};

    static IDENTITY_VERIFIED: AtomicBool = AtomicBool::new(false);
    static CRYPTO_STRENGTH: AtomicU16 = AtomicU16::new(0);
    static ACTIVE_PLATFORM: AtomicU8 = AtomicU8::new(0);
    static OFFLINE_MODE: AtomicBool = AtomicBool::new(false);
    static VERIFIED_FIELDS: AtomicU64 = AtomicU64::new(0);

    #[inline]
    fn compute_route_code(
        sensitivity_code: i32,
        chars: i32,
        identity_verified: bool,
        offline: bool,
    ) -> i32 {
        let is_sensitive_pii = sensitivity_code >= 2;
        if is_sensitive_pii && !identity_verified {
            return super::InferenceRoute::Blocked as i32;
        }
        if is_sensitive_pii || offline {
            return super::InferenceRoute::OnDeviceOnly as i32;
        }
        let safe_chars = if chars <= 0 {
            0usize
        } else {
            (chars as usize).min(super::MAX_FIELD_LENGTH)
        };
        if safe_chars <= super::MAX_ON_DEVICE_CHARS {
            super::InferenceRoute::HybridPreferLocal as i32
        } else {
            super::InferenceRoute::CloudFallback as i32
        }
    }

    #[no_mangle]
    pub extern "C" fn utl_abi_version() -> u32 {
        1
    }

    #[no_mangle]
    pub extern "C" fn utl_init_guard(platform_code: i32) {
        let code = if (0..=5).contains(&platform_code) {
            platform_code as u8
        } else {
            0
        };
        IDENTITY_VERIFIED.store(false, Ordering::SeqCst);
        CRYPTO_STRENGTH.store(0, Ordering::SeqCst);
        ACTIVE_PLATFORM.store(code, Ordering::SeqCst);
        OFFLINE_MODE.store(false, Ordering::SeqCst);
        VERIFIED_FIELDS.store(0, Ordering::SeqCst);
    }

    #[no_mangle]
    pub extern "C" fn utl_verify_identity(token_bits: i32, verified_out: *mut i32) -> i32 {
        let ok = token_bits >= super::MIN_AUTH_TOKEN_STRENGTH as i32;
        if ok {
            let clamped = (token_bits.min(4096)) as u16;
            IDENTITY_VERIFIED.store(true, Ordering::SeqCst);
            CRYPTO_STRENGTH.store(clamped, Ordering::SeqCst);
        } else {
            IDENTITY_VERIFIED.store(false, Ordering::SeqCst);
            CRYPTO_STRENGTH.store(0, Ordering::SeqCst);
        }
        let res = if ok { 1 } else { 0 };
        if !verified_out.is_null() {
            // SAFETY: The caller passed a valid pointer `verified_out`.
            unsafe {
                *verified_out = res;
            }
        }
        res
    }

    #[no_mangle]
    pub extern "C" fn utl_decide_route(
        sensitivity_code: i32,
        chars: i32,
        offline_flag: i32,
        route_out: *mut i32,
    ) -> i32 {
        let offline = offline_flag != 0;
        OFFLINE_MODE.store(offline, Ordering::SeqCst);
        let verified = IDENTITY_VERIFIED.load(Ordering::SeqCst);
        let code = compute_route_code(sensitivity_code, chars, verified, offline);
        if code != super::InferenceRoute::Blocked as i32 {
            VERIFIED_FIELDS.fetch_add(1, Ordering::Relaxed);
        }
        if !route_out.is_null() {
            // SAFETY: The caller passed a valid pointer `route_out`.
            unsafe {
                *route_out = code;
            }
        }
        code
    }

    #[no_mangle]
    pub extern "C" fn utl_decide_route_stateless(
        sensitivity_code: i32,
        chars: i32,
        identity_verified: i32,
        offline_flag: i32,
    ) -> i32 {
        compute_route_code(
            sensitivity_code,
            chars,
            identity_verified != 0,
            offline_flag != 0,
        )
    }

    #[no_mangle]
    pub extern "C" fn utl_alloc(len: usize) -> *mut u8 {
        if len == 0 {
            return core::ptr::null_mut();
        }
        let boxed = vec![0u8; len].into_boxed_slice();
        Box::into_raw(boxed) as *mut u8
    }

    #[no_mangle]
    pub extern "C" fn utl_dealloc(ptr: *mut u8, len: usize) {
        if ptr.is_null() || len == 0 {
            return;
        }
        // SAFETY: The pointer and length come from `utl_alloc(len)` and are freed at most once.
        unsafe {
            let slice_ptr = core::ptr::slice_from_raw_parts_mut(ptr, len);
            let _ = Box::from_raw(slice_ptr);
        }
    }

    #[no_mangle]
    pub extern "C" fn utl_sha256_hex(
        input_ptr: *const u8,
        input_len: usize,
        out_ptr: *mut u8,
        out_cap: usize,
    ) -> i32 {
        if out_ptr.is_null() || out_cap < 64 {
            return -1;
        }
        if input_len > 0 && input_ptr.is_null() {
            return -1;
        }
        let input: &[u8] = if input_len == 0 {
            &[]
        } else {
            // SAFETY: `input_ptr` is non-null and the caller guarantees a readable range of `input_len` bytes.
            unsafe { core::slice::from_raw_parts(input_ptr, input_len) }
        };
        let digest = super::sha256_hex(input);
        let bytes = digest.as_bytes();
        if bytes.len() != 64 {
            return -1;
        }
        // SAFETY: `out_ptr` is non-null and `out_cap >= 64`.
        unsafe {
            let out_slice = core::slice::from_raw_parts_mut(out_ptr, 64);
            out_slice.copy_from_slice(bytes);
        }
        64
    }
}

/// C-ABI vazba na Ada/SPARK knihovnu `Utl_Shield.C_ABI`
#[cfg(feature = "gnat_ffi")]
pub mod gnat_ffi {
    use core::ffi::c_int;

    extern "C" {
        pub fn utl_init_guard(platform_code: c_int);
        pub fn utl_verify_identity(token_bits: c_int, verified: *mut c_int);
        pub fn utl_decide_route(
            sensitivity_code: c_int,
            chars: c_int,
            offline_flag: c_int,
            route_code: *mut c_int,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guard_state_routing_parity() {
        let mut guard = GuardState::init(TargetPlatform::ConsolePlayStation5);
        assert_eq!(
            guard.decide_form_field_route(SensitivityLevel::SensitivePii, 64),
            InferenceRoute::Blocked
        );

        let sig = sha256_hex(b"ps5-dualsense-attestation");
        assert!(!guard.verify_crypto_identity(128, &sig));
        assert!(guard.verify_crypto_identity(256, &sig));

        assert_eq!(
            guard.decide_form_field_route(SensitivityLevel::SensitivePii, 64),
            InferenceRoute::OnDeviceOnly
        );
        assert_eq!(
            guard.decide_form_field_route(SensitivityLevel::Contextual, 200),
            InferenceRoute::HybridPreferLocal
        );
        assert_eq!(
            guard.decide_form_field_route(SensitivityLevel::Public, 4001),
            InferenceRoute::CloudFallback
        );

        guard.offline_mode = true;
        assert_eq!(
            guard.decide_form_field_route(SensitivityLevel::Public, 5000),
            InferenceRoute::OnDeviceOnly
        );
    }

    #[test]
    fn sha256_standard_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[cfg(not(feature = "gnat_ffi"))]
    #[test]
    fn ffi_exports_and_stateless_routes() {
        use core::sync::atomic::AtomicBool;
        static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _guard = LOCK.lock().expect("test mutex");
        let _ = AtomicBool::new(false);

        assert_eq!(ffi::utl_abi_version(), 1);
        assert_eq!(ffi::utl_decide_route_stateless(2, 100, 0, 0), 0);
        assert_eq!(ffi::utl_decide_route_stateless(2, 100, 1, 0), 1);
        assert_eq!(ffi::utl_decide_route_stateless(1, 4000, 0, 0), 2);
        assert_eq!(ffi::utl_decide_route_stateless(0, 4001, 0, 0), 3);
        assert_eq!(ffi::utl_decide_route_stateless(0, 4001, 0, 1), 1);

        ffi::utl_init_guard(4);
        let mut route = -1;
        assert_eq!(ffi::utl_decide_route(2, 50, 0, &mut route), 0);
        assert_eq!(route, 0);

        let mut verified = -1;
        assert_eq!(ffi::utl_verify_identity(128, &mut verified), 0);
        assert_eq!(verified, 0);
        assert_eq!(ffi::utl_verify_identity(256, &mut verified), 1);
        assert_eq!(verified, 1);

        assert_eq!(ffi::utl_decide_route(2, 50, 0, &mut route), 1);
        assert_eq!(route, 1);

        let msg = b"abc";
        let in_ptr = ffi::utl_alloc(msg.len());
        assert!(!in_ptr.is_null());
        unsafe {
            core::ptr::copy_nonoverlapping(msg.as_ptr(), in_ptr, msg.len());
        }
        let out_ptr = ffi::utl_alloc(64);
        assert!(!out_ptr.is_null());
        let written = ffi::utl_sha256_hex(in_ptr, msg.len(), out_ptr, 64);
        assert_eq!(written, 64);
        let hex = unsafe {
            let s = core::slice::from_raw_parts(out_ptr, 64);
            core::str::from_utf8(s).expect("ascii hex").to_string()
        };
        assert_eq!(
            hex,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        ffi::utl_dealloc(in_ptr, msg.len());
        ffi::utl_dealloc(out_ptr, 64);
        assert_eq!(ffi::utl_sha256_hex(core::ptr::null(), 0, core::ptr::null_mut(), 64), -1);
    }
}

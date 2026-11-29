#ifndef UTL_HYBRID_SHIELD_H
#define UTL_HYBRID_SHIELD_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Target platforms (parity with Utl_Shield.Hybrid_Guard & Rust TargetPlatform) */
#define UTL_PLATFORM_WEB_CHROME_NANO    0
#define UTL_PLATFORM_IOS_APPLE_FM       1
#define UTL_PLATFORM_ANDROID_GEMINI     2
#define UTL_PLATFORM_PC_DESKTOP         3
#define UTL_PLATFORM_CONSOLE_PS5        4
#define UTL_PLATFORM_CONSOLE_XBOX       5

/* Sensitivity levels */
#define UTL_SENSITIVITY_PUBLIC          0
#define UTL_SENSITIVITY_CONTEXTUAL      1
#define UTL_SENSITIVITY_SENSITIVE_PII   2

/* Inference routes */
#define UTL_ROUTE_BLOCKED               0
#define UTL_ROUTE_ON_DEVICE_ONLY        1
#define UTL_ROUTE_HYBRID_PREFER_LOCAL   2
#define UTL_ROUTE_CLOUD_FALLBACK        3

/** Returns ABI version of the UTL Hybrid AI Shield native/WASM core (1). */
uint32_t utl_abi_version(void);

/** Initializes the stateful guard for the specified platform code. */
void utl_init_guard(int32_t platform_code);

/** Verifies cryptographic identity strength (>= 256 bits). Returns 1 if verified, 0 otherwise. */
int32_t utl_verify_identity(int32_t token_bits, int32_t *verified_out);

/** Decides inference route using stateful guard and optional offline flag. */
int32_t utl_decide_route(
    int32_t sensitivity_code,
    int32_t chars,
    int32_t offline_flag,
    int32_t *route_out
);

/** Pure stateless inference route decision (ideal for Unity Jobs, Unreal tasks, and WASM). */
int32_t utl_decide_route_stateless(
    int32_t sensitivity_code,
    int32_t chars,
    int32_t identity_verified,
    int32_t offline_flag
);

/** Allocates/frees linear buffers (primarily for WASM and cross-boundary FFI callers). */
uint8_t *utl_alloc(size_t len);
void utl_dealloc(uint8_t *ptr, size_t len);

/** Computes lowercase ASCII SHA-256 hex (64 bytes, not NUL-terminated). Returns 64 or -1 on error. */
int32_t utl_sha256_hex(
    const uint8_t *input_ptr,
    size_t input_len,
    uint8_t *out_ptr,
    size_t out_cap
);

#ifdef __cplusplus
}
#endif

#endif /* UTL_HYBRID_SHIELD_H */

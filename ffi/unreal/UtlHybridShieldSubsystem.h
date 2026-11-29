#pragma once

#include "../include/utl_hybrid_shield.h"
#include <string>

/**
 * Lightweight C++ wrapper for Unreal Engine (PS5, Xbox Series, PC, Android, iOS).
 * Needs no Unreal headers on the C core build side; in a UE project it can be attached to a UGameInstanceSubsystem.
 */
enum class EUtlInferenceRoute : int32_t
{
    Blocked = UTL_ROUTE_BLOCKED,
    OnDeviceOnly = UTL_ROUTE_ON_DEVICE_ONLY,
    HybridPreferLocal = UTL_ROUTE_HYBRID_PREFER_LOCAL,
    CloudFallback = UTL_ROUTE_CLOUD_FALLBACK
};

enum class EUtlSensitivity : int32_t
{
    Public = UTL_SENSITIVITY_PUBLIC,
    Contextual = UTL_SENSITIVITY_CONTEXTUAL,
    SensitivePii = UTL_SENSITIVITY_SENSITIVE_PII
};

class FUtlHybridShieldBridge
{
public:
    static inline uint32_t GetAbiVersion()
    {
        return utl_abi_version();
    }

    static inline void InitPlatform(int32_t PlatformCode = UTL_PLATFORM_CONSOLE_PS5)
    {
        utl_init_guard(PlatformCode);
    }

    static inline EUtlInferenceRoute DecideRouteStateless(
        EUtlSensitivity Sensitivity,
        int32_t Chars,
        bool bIdentityVerified,
        bool bOfflineMode)
    {
        const int32_t Code = utl_decide_route_stateless(
            static_cast<int32_t>(Sensitivity),
            Chars,
            bIdentityVerified ? 1 : 0,
            bOfflineMode ? 1 : 0
        );
        return static_cast<EUtlInferenceRoute>(Code);
    }

    static inline std::string ComputeSha256Hex(const std::string& Payload)
    {
        char OutBuf[65] = {0};
        const int32_t Written = utl_sha256_hex(
            reinterpret_cast<const uint8_t*>(Payload.data()),
            Payload.size(),
            reinterpret_cast<uint8_t*>(OutBuf),
            64
        );
        return (Written == 64) ? std::string(OutBuf, 64) : std::string();
    }

    static inline const char* GetDefaultRestEndpoint()
    {
        return "http://127.0.0.1:8787/api/v1/route";
    }

    static inline const char* GetDefaultWebSocketEndpoint()
    {
        return "ws://127.0.0.1:8787/ws";
    }
};

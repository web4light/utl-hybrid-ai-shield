using System;
using System.Runtime.InteropServices;
using System.Text;

namespace UtlHybridAiShield
{
    public enum UtlPlatform
    {
        WebChromeNano = 0,
        IosAppleFm = 1,
        AndroidGeminiNano = 2,
        PcDesktop = 3,
        ConsolePlayStation5 = 4,
        ConsoleXbox = 5
    }

    public enum UtlSensitivity
    {
        Public = 0,
        Contextual = 1,
        SensitivePii = 2
    }

    public enum UtlInferenceRoute
    {
        Blocked = 0,
        OnDeviceOnly = 1,
        HybridPreferLocal = 2,
        CloudFallback = 3
    }

    /// <summary>
    /// Universal C-ABI wrapper for Unity (PC, Xbox, PS5, Android, iOS, WebGL)
    /// + helper configurator for the REST/WebSocket bridge.
    /// </summary>
    public static class UtlHybridShieldNative
    {
#if UNITY_IOS || UNITY_PLAYSTATION || UNITY_PS5 || UNITY_WEBGL
        private const string LibName = "__Internal";
#else
        private const string LibName = "utl_hybrid_shield_core";
#endif

        public const string DefaultRestBridgeUrl = "http://127.0.0.1:8787";
        public const string DefaultWebSocketBridgeUrl = "ws://127.0.0.1:8787/ws";

        [DllImport(LibName, CallingConvention = CallingConvention.Cdecl)]
        public static extern uint utl_abi_version();

        [DllImport(LibName, CallingConvention = CallingConvention.Cdecl)]
        public static extern void utl_init_guard(int platformCode);

        [DllImport(LibName, CallingConvention = CallingConvention.Cdecl)]
        public static extern int utl_verify_identity(int tokenBits, out int verifiedOut);

        [DllImport(LibName, CallingConvention = CallingConvention.Cdecl)]
        public static extern int utl_decide_route(
            int sensitivityCode,
            int chars,
            int offlineFlag,
            out int routeOut
        );

        [DllImport(LibName, CallingConvention = CallingConvention.Cdecl)]
        public static extern int utl_decide_route_stateless(
            int sensitivityCode,
            int chars,
            int identityVerified,
            int offlineFlag
        );

        [DllImport(LibName, CallingConvention = CallingConvention.Cdecl)]
        private static extern int utl_sha256_hex(
            byte[] inputPtr,
            UIntPtr inputLen,
            byte[] outPtr,
            UIntPtr outCap
        );

        public static UtlInferenceRoute DecideRoute(
            UtlSensitivity sensitivity,
            int charCount,
            bool identityVerified,
            bool offlineMode)
        {
            int code = utl_decide_route_stateless(
                (int)sensitivity,
                charCount,
                identityVerified ? 1 : 0,
                offlineMode ? 1 : 0
            );
            return Enum.IsDefined(typeof(UtlInferenceRoute), code)
                ? (UtlInferenceRoute)code
                : UtlInferenceRoute.Blocked;
        }

        public static string Sha256Hex(string input)
        {
            byte[] inputBytes = Encoding.UTF8.GetBytes(input ?? string.Empty);
            byte[] outBuf = new byte[64];
            int written = utl_sha256_hex(
                inputBytes,
                (UIntPtr)inputBytes.Length,
                outBuf,
                (UIntPtr)outBuf.Length
            );
            if (written != 64)
            {
                throw new InvalidOperationException($"utl_sha256_hex failed with code {written}");
            }
            return Encoding.ASCII.GetString(outBuf, 0, 64);
        }

        public static string BuildBridgeRouteEndpoint(string baseUrl = DefaultRestBridgeUrl)
        {
            return (baseUrl ?? DefaultRestBridgeUrl).TrimEnd('/') + "/api/v1/route";
        }
    }
}

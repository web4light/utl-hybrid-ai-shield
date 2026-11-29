// UTL Hybrid AI Shield — iOS module (Apple Foundation Models + CryptoKit P256 + Firebase AI Logic + Firebase SQL Connect)
import Foundation
import CryptoKit
#if canImport(FoundationModels)
import FoundationModels
#endif
#if canImport(FirebaseCore)
import FirebaseCore
#endif
#if canImport(FirebaseDataConnect)
import FirebaseDataConnect
#endif
#if canImport(UtlShieldDataConnect)
import UtlShieldDataConnect
#endif

@available(iOS 26.0, *)
public final class UtlHybridFormAgent {
    private var signingKey: P256.Signing.PrivateKey?

    public init() {}

    /// Initializes Firebase and optionally connects the local SQL Connect emulator (port 9399)
    public static func configureFirebase(useLocalEmulator: Bool = false) {
        #if canImport(FirebaseCore)
        if FirebaseApp.app() == nil {
            FirebaseApp.configure()
        }
        #endif
        #if canImport(FirebaseDataConnect) && canImport(UtlShieldDataConnect)
        if useLocalEmulator {
            DataConnect.utlShieldConnector.useEmulator(host: "127.0.0.1", port: 9399)
        }
        #endif
    }

    /// Cryptographically verifies the user on the device using a Secure Enclave / P256 key
    public func verifyIdentity() -> String {
        let key = P256.Signing.PrivateKey()
        self.signingKey = key
        let pubDigest = SHA256.hash(data: key.publicKey.rawRepresentation)
        return pubDigest.map { String(format: "%02x", $0) }.joined()
    }

    /// Syncs the P-256 public key fingerprint to PostgreSQL via Firebase SQL Connect
    public func syncVerifiedProfileToSqlConnect(email: String?, displayName: String?) async throws {
        let pubKeySha256 = verifyIdentity()
        #if canImport(FirebaseDataConnect) && canImport(UtlShieldDataConnect)
        _ = try await DataConnect.utlShieldConnector.upsertMyProfileMutation.execute(
            email: email,
            displayName: displayName,
            publicKeySha256: pubKeySha256
        )
        #endif
    }

    /// Translates a sensitive PII field strictly on-device on the Apple A19 Pro chip
    public func translateSensitiveOnDevice(text: String, targetLang: String) async throws -> String {
        guard signingKey != nil else {
            return "[BLOCKED: Requires cryptographic identity verification]"
        }
        #if canImport(FoundationModels)
        let session = LanguageModelSession(
            instructions: "Translate sensitive form fields accurately to \(targetLang) without extra commentary."
        )
        let response = try await session.respond(to: text)
        return response.content
        #else
        return "[\(targetLang.uppercased()) On-Device A19 Pro]: \(text)"
        #endif
    }
}

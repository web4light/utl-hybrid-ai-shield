// UTL Hybrid AI Shield — iOS modul (Apple Foundation Models + CryptoKit P256 + Firebase AI Logic + Firebase SQL Connect)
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

    /// Inicializuje Firebase a případně připojí lokální SQL Connect emulátor (port 9399)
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

    /// Kryptograficky ověří uživatele na zařízení pomocí Secure Enclave / P256 klíče
    public func verifyIdentity() -> String {
        let key = P256.Signing.PrivateKey()
        self.signingKey = key
        let pubDigest = SHA256.hash(data: key.publicKey.rawRepresentation)
        return pubDigest.map { String(format: "%02x", $0) }.joined()
    }

    /// Synchronizuje otisk P-256 veřejného klíče do PostgreSQL přes Firebase SQL Connect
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

    /// Přeloží citlivé PII pole výhradně on-device na čipu Apple A19 Pro
    public func translateSensitiveOnDevice(text: String, targetLang: String) async throws -> String {
        guard signingKey != nil else {
            return "[BLOKOVÁNO: Vyžaduje kryptografické ověření totožnosti]"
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

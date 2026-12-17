// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "ChurchScreensPlayer",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "ChurchScreensPlayer", targets: ["ChurchScreensPlayer"]),
        .library(name: "PlayerCore", targets: ["PlayerCore"]),
    ],
    targets: [
        // Everything that can be tested without a GUI: protocol, timeline, cache, compositor, NDI sender.
        .target(name: "PlayerCore", path: "Sources/PlayerCore"),
        .executableTarget(name: "ChurchScreensPlayer", dependencies: ["PlayerCore"], path: "Sources/ChurchScreensPlayer"),
        .testTarget(name: "PlayerCoreTests", dependencies: ["PlayerCore"], path: "Tests/PlayerCoreTests"),
    ],
    swiftLanguageVersions: [.v5]
)

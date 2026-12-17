import SwiftUI

enum Brand {
    static let pine = Color(red: 0.047, green: 0.235, blue: 0.188)
    static let pine700 = Color(red: 0.07, green: 0.30, blue: 0.24)
    static let candle = Color(red: 0.914, green: 0.635, blue: 0.231)
    static let live = Color(red: 0.18, green: 0.62, blue: 0.40)
    static let offline = Color(red: 0.78, green: 0.27, blue: 0.22)
}

/// The ChurchScreens mark: an arch with a candle-lit inner arch.
struct ArchShape: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        let rad = r.width / 2
        p.move(to: CGPoint(x: r.minX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + rad))
        p.addArc(center: CGPoint(x: r.midX, y: r.minY + rad), radius: rad, startAngle: .degrees(180), endAngle: .degrees(0), clockwise: false)
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}
struct Mark: View {
    var size: CGFloat = 28
    var body: some View {
        ZStack(alignment: .bottom) {
            ArchShape().fill(Brand.pine)
            ArchShape().fill(Brand.candle).frame(width: size * 0.5, height: size * 0.62).padding(.bottom, 0)
        }
        .frame(width: size * 0.8, height: size)
    }
}

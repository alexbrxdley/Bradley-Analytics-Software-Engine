// The Home Screen and Lock Screen widgets (iOS 17 and later). Each one asks bradley-analytics.com/widget?team=... for the
// team picked in the widget itself (hold the widget > Edit Widget), so it needs nothing from the app.
import AppIntents
import SwiftUI
import WidgetKit

let gold = Color(red: 0.961, green: 0.827, blue: 0.439)
let ink = Color(red: 0.957, green: 0.945, blue: 0.918)
let night = Color(red: 0.05, green: 0.047, blue: 0.043)

// MARK: - what the site sends

struct Side: Codable { var t: String; var c: String; var s: Int; var r: String }
struct Game: Codable { var id: String; var state: String; var start: String; var status: String; var away: Side; var home: Side; var url: String }
struct Row: Codable { var t: String; var w: Int; var l: Int; var seed: Int; var me: Bool }
struct Clip: Codable { var title: String; var kind: String; var url: String }
struct Feed: Codable {
    var team: String; var tri: String; var color: String
    var game: Game?; var next: Game?
    var wp: [Double]; var shots: [[Double]]; var race: [Row]; var highlight: Clip?
    var now: Game? { game ?? next }
}

enum Team: String, AppEnum {
    case ATL, BOS, BKN, CHA, CHI, CLE, DAL, DEN, DET, GS, HOU, IND, LAC, LAL, MEM, MIA, MIL, MIN, NO, NY, OKC, ORL, PHI, PHX, POR, SAC, SA, TOR, UTAH, WSH
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Team"
    static var caseDisplayRepresentations: [Team: DisplayRepresentation] = [
        .ATL: "Atlanta", .BOS: "Boston", .BKN: "Brooklyn", .CHA: "Charlotte", .CHI: "Chicago", .CLE: "Cleveland", .DAL: "Dallas", .DEN: "Denver", .DET: "Detroit", .GS: "Golden State",
        .HOU: "Houston", .IND: "Indiana", .LAC: "LA Clippers", .LAL: "LA Lakers", .MEM: "Memphis", .MIA: "Miami", .MIL: "Milwaukee", .MIN: "Minnesota", .NO: "New Orleans", .NY: "New York",
        .OKC: "Oklahoma City", .ORL: "Orlando", .PHI: "Philadelphia", .PHX: "Phoenix", .POR: "Portland", .SAC: "Sacramento", .SA: "San Antonio", .TOR: "Toronto", .UTAH: "Utah", .WSH: "Washington"
    ]
}

struct PickTeam: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Your team"
    static var description = IntentDescription("The team this widget follows.")
    @Parameter(title: "Team", default: .NY) var team: Team
}

// MARK: - when it refreshes

struct Entry: TimelineEntry { let date: Date; let feed: Feed? }

struct Provider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, feed: sample) }
    func snapshot(for configuration: PickTeam, in context: Context) async -> Entry {
        if context.isPreview { return Entry(date: .now, feed: sample) }
        return Entry(date: .now, feed: await load(configuration.team))
    }
    func timeline(for configuration: PickTeam, in context: Context) async -> Timeline<Entry> {
        let feed = await load(configuration.team)
        var wait: TimeInterval = 45 * 60                                       // (iOS allows each widget a few dozen refreshes a day)
        if feed == nil { wait = 10 * 60 }
        else if feed?.game?.state == "in" { wait = 6 * 60 }
        else if let g = feed?.now, g.state == "pre", let tip = stamp(g.start), tip > .now { wait = min(wait, tip.timeIntervalSinceNow + 120) }
        return Timeline(entries: [Entry(date: .now, feed: feed)], policy: .after(.now.addingTimeInterval(max(120, wait))))
    }
    func load(_ team: Team) async -> Feed? {
        guard let url = URL(string: "https://www.bradley-analytics.com/widget?team=" + team.rawValue) else { return nil }
        var ask = URLRequest(url: url)
        ask.timeoutInterval = 12
        guard let (data, _) = try? await URLSession.shared.data(for: ask) else { return nil }
        return try? JSONDecoder().decode(Feed.self, from: data)
    }
}

func stamp(_ s: String) -> Date? {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(identifier: "UTC")
    f.dateFormat = s.count > 17 ? "yyyy-MM-dd'T'HH:mm:ss'Z'" : "yyyy-MM-dd'T'HH:mm'Z'"
    return f.date(from: s)
}
func tipText(_ s: String) -> String {
    guard let d = stamp(s) else { return "" }
    return d.formatted(.dateTime.weekday(.abbreviated).hour().minute())
}
func link(_ page: String) -> URL? {
    var u = URLComponents()
    u.scheme = "bradleyanalytics"
    u.host = "open"
    u.queryItems = [URLQueryItem(name: "u", value: page)]
    return u.url
}
func tint(_ hex: String) -> Color {
    let v = Int(hex, radix: 16) ?? 0x444444
    return Color(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
}

// MARK: - pieces

struct Badge: View {
    let side: Side
    var size: CGFloat = 36
    var body: some View {
        Text(side.t).font(.system(size: size * 0.34, weight: .heavy)).foregroundStyle(.white)
            .frame(width: size, height: size).background(Circle().fill(tint(side.c)))
    }
}

struct ScoreRow: View {
    let game: Game
    var size: CGFloat = 36
    var body: some View {
        HStack(spacing: 8) {
            Badge(side: game.away, size: size)
            if game.state != "pre" { Text("\(game.away.s)").font(.system(size: size * 0.74, weight: .bold)).foregroundStyle(ink) }
            Spacer(minLength: 2)
            Text(game.state == "pre" ? tipText(game.start) : game.status).font(.system(size: size * 0.34, weight: .bold)).foregroundStyle(game.state == "in" ? gold : ink.opacity(0.65)).lineLimit(1).minimumScaleFactor(0.6)
            Spacer(minLength: 2)
            if game.state != "pre" { Text("\(game.home.s)").font(.system(size: size * 0.74, weight: .bold)).foregroundStyle(ink) }
            Badge(side: game.home, size: size)
        }
        .monospacedDigit()
    }
}

struct Note: View {
    let top: String
    let small: String
    var body: some View {
        VStack(spacing: 3) {
            Text(top).font(.system(size: 14, weight: .bold)).foregroundStyle(ink)
            Text(small).font(.system(size: 12)).foregroundStyle(ink.opacity(0.6)).multilineTextAlignment(.center)
        }
    }
}

struct Bar: View {
    let value: Double
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.white.opacity(0.2))
                Capsule().fill(gold).frame(width: max(6, g.size.width * value / 100))
            }
        }
        .frame(height: 6)
    }
}

// MARK: - Live Game

struct LiveView: View {
    @Environment(\.widgetFamily) var family
    let feed: Feed?
    var body: some View {
        if let f = feed, let g = f.now {
            content(f, g).widgetURL(link(g.url))
        } else {
            Note(top: feed?.tri ?? "Bradley Analytics", small: feed == nil ? "Connecting" : "No games coming up")
        }
    }
    @ViewBuilder func content(_ f: Feed, _ g: Game) -> some View {
        let win = g.state == "in" ? f.wp.last : nil
        switch family {
        case .accessoryInline:
            Text(g.state == "pre" ? "\(g.away.t) at \(g.home.t) \(tipText(g.start))" : "\(g.away.t) \(g.away.s)  \(g.home.t) \(g.home.s)  \(g.status)")
        case .accessoryCircular:
            if let w = win {
                Gauge(value: w, in: 0...100) { Text(f.tri) } currentValueLabel: { Text("\(Int(w))") }.gaugeStyle(.accessoryCircular)
            } else {
                VStack(spacing: 0) {
                    Text(g.away.t).font(.system(size: 12, weight: .bold))
                    Text(g.state == "pre" ? "at" : "\(g.away.s)-\(g.home.s)").font(.system(size: 10))
                    Text(g.home.t).font(.system(size: 12, weight: .bold))
                }
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(g.state == "pre" ? "\(g.away.t) at \(g.home.t)" : "\(g.away.t) \(g.away.s)  \(g.home.t) \(g.home.s)").font(.headline)
                Text(g.state == "pre" ? tipText(g.start) : g.status).font(.caption)
                if let w = win { Text("\(f.tri) \(Int(w))% to win").font(.caption) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .systemSmall:
            VStack(spacing: 8) {
                line(g.away, g.state != "pre")
                line(g.home, g.state != "pre")
                Text(g.state == "pre" ? tipText(g.start) : g.status).font(.system(size: 12, weight: .bold)).foregroundStyle(g.state == "in" ? gold : ink.opacity(0.65))
                if let w = win { Bar(value: w) }
            }
        default:
            VStack(spacing: 14) {
                ScoreRow(game: g, size: 42)
                if let w = win {
                    VStack(spacing: 5) {
                        Text("\(f.tri) \(Int(w))% to win").font(.system(size: 12, weight: .bold)).foregroundStyle(gold)
                        Bar(value: w)
                    }
                } else {
                    HStack { Text(g.away.r); Spacer(); Text(g.home.r) }.font(.system(size: 12)).foregroundStyle(ink.opacity(0.6))
                }
            }
        }
    }
    func line(_ s: Side, _ score: Bool) -> some View {
        HStack {
            Badge(side: s, size: 32)
            Spacer()
            Text(score ? "\(s.s)" : s.r).font(.system(size: score ? 26 : 14, weight: .bold)).foregroundStyle(ink).monospacedDigit()
        }
    }
}

// MARK: - Win Chance

struct ChanceView: View {
    let feed: Feed?
    var body: some View {
        if let f = feed, let g = f.now {
            VStack(spacing: 8) {
                ScoreRow(game: g, size: 32)
                if f.wp.count > 1 {
                    GeometryReader { box in
                        let w = box.size.width, h = box.size.height
                        ZStack(alignment: .topLeading) {
                            Path { p in p.move(to: CGPoint(x: 0, y: h / 2)); p.addLine(to: CGPoint(x: w, y: h / 2)) }.stroke(Color.white.opacity(0.2), lineWidth: 1)
                            Path { p in
                                for (i, v) in f.wp.enumerated() {
                                    let at = CGPoint(x: w * CGFloat(i) / CGFloat(f.wp.count - 1), y: h * CGFloat(100 - v) / 100)
                                    if i == 0 { p.move(to: at) } else { p.addLine(to: at) }
                                }
                            }
                            .stroke(gold, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                            Text("\(f.tri) \(Int(f.wp.last ?? 50))%").font(.system(size: 12, weight: .bold)).foregroundStyle(gold)
                        }
                    }
                } else {
                    Spacer(minLength: 0)
                    Text("The win-chance line starts at tip-off").font(.system(size: 12)).foregroundStyle(ink.opacity(0.6))
                    Spacer(minLength: 0)
                }
            }
            .widgetURL(link(g.url))
        } else {
            Note(top: feed?.tri ?? "Bradley Analytics", small: feed == nil ? "Connecting" : "No games coming up")
        }
    }
}

// MARK: - Shot Map

struct ShotsView: View {
    let feed: Feed?
    var body: some View {
        if let f = feed {
            VStack(spacing: 6) {
                HStack {
                    Text("\(f.tri) shots").foregroundStyle(ink)
                    Spacer()
                    Text(f.shots.isEmpty ? (f.now.map { tipText($0.start) } ?? "") : "\(f.shots.filter { $0.count > 2 && $0[2] == 1 }.count) of \(f.shots.count)").foregroundStyle(gold)
                }
                .font(.system(size: 13, weight: .bold))
                Canvas { ctx, size in
                    let k = min(size.width / 50, size.height / 34), x0 = (size.width - 50 * k) / 2
                    var c = Path()
                    c.move(to: CGPoint(x: x0, y: 1)); c.addLine(to: CGPoint(x: x0 + 50 * k, y: 1))
                    c.addRect(CGRect(x: x0 + 17 * k, y: 1, width: 16 * k, height: 19 * k))
                    c.addEllipse(in: CGRect(x: x0 + 24.1 * k, y: 4.35 * k, width: 1.8 * k, height: 1.8 * k))
                    c.move(to: CGPoint(x: x0 + 3 * k, y: 1)); c.addLine(to: CGPoint(x: x0 + 3 * k, y: 14 * k))
                    c.move(to: CGPoint(x: x0 + 47 * k, y: 1)); c.addLine(to: CGPoint(x: x0 + 47 * k, y: 14 * k))
                    var arc = Path()
                    arc.addArc(center: CGPoint(x: x0 + 25 * k, y: 5.25 * k), radius: 23.75 * k, startAngle: .degrees(22), endAngle: .degrees(158), clockwise: false)
                    ctx.stroke(c, with: .color(.white.opacity(0.32)), lineWidth: 1.2)
                    ctx.stroke(arc, with: .color(.white.opacity(0.32)), lineWidth: 1.2)
                    let r = max(2.4, 0.75 * k)
                    for s in f.shots where s.count > 2 && s[1] + 5.25 <= 34 {
                        let dot = Path(ellipseIn: CGRect(x: x0 + CGFloat(s[0]) * k - r, y: max(1, CGFloat(s[1]) + 5.25) * k - r, width: 2 * r, height: 2 * r))
                        if s[2] == 1 { ctx.fill(dot, with: .color(gold)) } else { ctx.stroke(dot, with: .color(.white.opacity(0.6)), lineWidth: 1.4) }
                    }
                }
            }
            .widgetURL(link(f.now?.url ?? "index.html"))
        } else {
            Note(top: "Bradley Analytics", small: "Connecting")
        }
    }
}

// MARK: - Playoff Race

struct RaceView: View {
    let feed: Feed?
    var body: some View {
        if let f = feed, !f.race.isEmpty {
            VStack(spacing: 6) {
                ForEach(f.race, id: \.t) { r in
                    HStack(spacing: 8) {
                        Text("\(r.seed)").foregroundStyle(ink.opacity(0.5)).frame(width: 18, alignment: .trailing)
                        Text(r.t).fontWeight(r.me ? .heavy : .regular)
                        Spacer()
                        Text("\(r.w)-\(r.l)").fontWeight(r.me ? .heavy : .regular)
                    }
                    .font(.system(size: 14)).foregroundStyle(r.me ? gold : ink).monospacedDigit()
                }
            }
            .widgetURL(link("index.html"))
        } else {
            Note(top: "Playoff Race", small: feed == nil ? "Connecting" : "Standings aren't in yet")
        }
    }
}

// MARK: - Latest Highlight

struct ClipView: View {
    let feed: Feed?
    var body: some View {
        if let f = feed, let h = f.highlight {
            HStack(spacing: 14) {
                Image(systemName: "play.circle.fill").font(.system(size: 46)).foregroundStyle(gold)
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(f.tri) \u{00B7} \(h.kind)").font(.system(size: 12, weight: .bold)).foregroundStyle(gold)
                    Text(h.title).font(.system(size: 16, weight: .bold)).foregroundStyle(ink).lineLimit(3)
                }
                Spacer(minLength: 0)
            }
            .widgetURL(link(h.url.isEmpty ? "index.html" : h.url))
        } else {
            Note(top: "Highlights", small: feed == nil ? "Connecting" : "The next one shows here")
        }
    }
}

// MARK: - the widgets

struct LiveWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "live", intent: PickTeam.self, provider: Provider()) { e in LiveView(feed: e.feed).containerBackground(night, for: .widget) }
            .configurationDisplayName("Live Game").description("Your team's score, clock and chance to win.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryInline, .accessoryCircular, .accessoryRectangular])
    }
}
struct ChanceWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "chance", intent: PickTeam.self, provider: Provider()) { e in ChanceView(feed: e.feed).containerBackground(night, for: .widget) }
            .configurationDisplayName("Win Chance").description("The chance to win, all through the game.")
            .supportedFamilies([.systemMedium, .systemLarge])
    }
}
struct ShotsWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "shots", intent: PickTeam.self, provider: Provider()) { e in ShotsView(feed: e.feed).containerBackground(night, for: .widget) }
            .configurationDisplayName("Shot Map").description("Where your team is shooting from tonight.")
            .supportedFamilies([.systemSmall, .systemLarge])
    }
}
struct RaceWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "race", intent: PickTeam.self, provider: Provider()) { e in RaceView(feed: e.feed).containerBackground(night, for: .widget) }
            .configurationDisplayName("Playoff Race").description("Your team and the teams right around it.")
            .supportedFamilies([.systemSmall])
    }
}
struct ClipWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "highlight", intent: PickTeam.self, provider: Provider()) { e in ClipView(feed: e.feed).containerBackground(night, for: .widget) }
            .configurationDisplayName("Latest Highlight").description("Your team's newest one. Tap to watch.")
            .supportedFamilies([.systemMedium])
    }
}

@main
struct BAWidgets: WidgetBundle {
    var body: some Widget {
        LiveWidget()
        ChanceWidget()
        ShotsWidget()
        RaceWidget()
        ClipWidget()
    }
}

let sample = Feed(team: "NY", tri: "NYK", color: "F58426",
    game: Game(id: "0", state: "in", start: "2026-12-30T00:30Z", status: "Q3 4:12", away: Side(t: "BOS", c: "007A33", s: 84, r: "22-9"), home: Side(t: "NYK", c: "F58426", s: 88, r: "24-8"), url: "index.html"),
    next: nil, wp: [50, 55, 48, 42, 51, 60, 57, 64], shots: [[25, 2, 1], [8, 12, 1], [40, 18, 0], [25, 24, 1], [22, 6, 0], [47, 3, 1]],
    race: [Row(t: "CLE", w: 25, l: 7, seed: 1, me: false), Row(t: "NYK", w: 24, l: 8, seed: 2, me: true), Row(t: "BOS", w: 22, l: 9, seed: 3, me: false)],
    highlight: Clip(title: "The step-back three to end the quarter", kind: "THREE", url: ""))

// After `npx cap add ios` / `npx cap add android`: puts this app's own things into the project Capacitor made (icons, the
// launch screen, permissions, links, version). Everything it needs is in native.json and native/.
//   node tools/native_setup.mjs ios|android [--plain]      --plain: without the widgets and other native code
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const plat = process.argv[2], plain = process.argv.includes("--plain");
const N = JSON.parse(fs.readFileSync("native.json", "utf8")), CAP = JSON.parse(fs.readFileSync("capacitor.config.json", "utf8"));
const ipad = process.argv.includes("--ipad");   // (chosen when the build is started: .github/workflows/app-iphone.yml)
const build = String(process.env.BUILD_NUMBER || 1), rd = (f) => fs.readFileSync(f, "utf8"), wr = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const must = (s, a, b, what) => { if (!s.includes(a)) throw new Error("native_setup: couldn't find " + what); return s.replace(a, b); };
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
// a plain picture of one colour (the launch screen: the app's own opening follows it)
function solid(w, h, hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3);
  const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (d) => { let c = 0xffffffff; for (const v of d) c = T[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const part = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), q = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(q)); return Buffer.concat([l, q, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(row)), { level: 9 })), part("IEND", Buffer.alloc(0))]);
}

if (plat === "ios") {
  const A = "ios/App/App/", P = A + "Info.plist", J = "ios/App/App.xcodeproj/project.pbxproj";
  let s = rd(P);
  const arr = (l) => "<array>" + l.map((x) => `<string>${x}</string>`).join("") + "</array>", add = [];
  for (const k in N.iosPermissions) add.push(`<key>${k}</key><string>${xml(N.iosPermissions[k])}</string>`);
  if ((N.iosBackgroundModes || []).length) add.push("<key>UIBackgroundModes</key>" + arr(N.iosBackgroundModes));
  add.push(`<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>${CAP.appId}</string><key>CFBundleURLSchemes</key>${arr([N.scheme])}</dict></array>`);
  add.push("<key>ITSAppUsesNonExemptEncryption</key><false/>");                 // (only ordinary https: no export paperwork)
  s = s.replace(/<key>UISupportedInterfaceOrientations(~ipad)?<\/key>\s*<array>[\s\S]*?<\/array>/g, (m, pad) => pad ? (ipad ? "<key>UISupportedInterfaceOrientations~ipad</key>" + arr(["UIInterfaceOrientationPortrait", "UIInterfaceOrientationPortraitUpsideDown", "UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"]) : "") : "<key>UISupportedInterfaceOrientations</key>" + arr(N.iosOrientations));
  s = s.replace(/<\/dict>\s*<\/plist>\s*$/, add.join("\n\t") + "\n</dict>\n</plist>\n"); wr(P, s);
  let j = rd(J);
  j = j.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${N.version};`).replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`).replace(/TARGETED_DEVICE_FAMILY = "1,2";/g, `TARGETED_DEVICE_FAMILY = "${ipad ? "1,2" : "1"}";`);
  wr(J, j);
  fs.rmSync(A + "Assets.xcassets/AppIcon.appiconset", { recursive: true, force: true });
  fs.cpSync("native/ios/AppIcon.appiconset", A + "Assets.xcassets/AppIcon.appiconset", { recursive: true });
  const sp = A + "Assets.xcassets/Splash.imageset/", pic = solid(400, 400, N.background); for (const f of fs.readdirSync(sp)) if (/\.png$/.test(f)) fs.writeFileSync(sp + f, pic);
  if (N.iosPush) {
    let d = rd(A + "AppDelegate.swift");
    d = must(d, "    func applicationWillResignActive", `    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func applicationWillResignActive`, "the app's start file"); wr(A + "AppDelegate.swift", d);
    wr("build/App.entitlements", '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>aps-environment</key><string>production</string></dict></plist>\n');
  }
  console.log("iOS project ready: " + CAP.appName + " " + N.version + " (" + build + ")");
} else if (plat === "android") {
  const M = "android/app/src/main/", F = M + "AndroidManifest.xml", G = "android/app/build.gradle", R = M + "res/";
  let g = rd(G); g = must(g, "versionCode 1", "versionCode " + build, "the version number"); g = must(g, 'versionName "1.0"', `versionName "${N.version}"`, "the version name"); wr(G, g);
  fs.rmSync(R + "mipmap-anydpi-v26", { recursive: true, force: true }); for (const d of fs.readdirSync(R)) if (d.startsWith("mipmap")) for (const f of fs.readdirSync(R + d)) fs.rmSync(R + d + "/" + f);
  for (const d of fs.readdirSync(R)) if (d.startsWith("drawable")) for (const f of fs.readdirSync(R + d)) if (f === "splash.png") fs.rmSync(R + d + "/" + f);
  for (const f of ["drawable/ic_launcher_background.xml", "drawable-v24/ic_launcher_foreground.xml", "values/ic_launcher_background.xml"]) fs.rmSync(R + f, { force: true });
  wr(R + "drawable/splash.xml", `<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android"><solid android:color="${N.background}" /></shape>\n`);
  wr(R + "values/app_colors.xml", `<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="launch_back">${N.background}</color></resources>\n`);
  const own = (d, f) => /layout|xml|widget/.test(d) || /widget/.test(f);                     // (the widgets' own files)
  for (const d of fs.readdirSync("native/android/res")) for (const f of fs.readdirSync("native/android/res/" + d)) if (!plain && N.androidWidgets || !own(d, f)) fs.cpSync(`native/android/res/${d}/${f}`, R + d + "/" + f);
  if (!fs.existsSync(R + "mipmap-anydpi-v26/ic_launcher.xml")) for (const n of ["ic_launcher", "ic_launcher_round"]) wr(R + `mipmap-anydpi-v26/${n}.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/launch_back" /><foreground android:drawable="@mipmap/ic_launcher_foreground" /></adaptive-icon>\n');
  let st = rd(R + "values/styles.xml"); st = must(st, '<item name="android:background">@drawable/splash</item>', '<item name="android:background">@drawable/splash</item>\n        <item name="windowSplashScreenBackground">@color/launch_back</item>', "the launch screen"); wr(R + "values/styles.xml", st);
  let m = rd(F), J = M + "java/" + CAP.appId.replace(/\./g, "/") + "/";
  m = must(m, '<uses-permission android:name="android.permission.INTERNET" />', '<uses-permission android:name="android.permission.INTERNET" />' + N.androidPermissions.map((p) => `\n    <uses-permission android:name="android.permission.${p}" />`).join("") + (N.androidPermissions.includes("CAMERA") ? '\n    <uses-feature android:name="android.hardware.camera" android:required="false" />' : "") + (N.androidPermissions.some((p) => /LOCATION/.test(p)) ? '\n    <uses-feature android:name="android.hardware.location.gps" android:required="false" />' : ""), "the permissions");
  m = must(m, "</intent-filter>", `</intent-filter>\n            <intent-filter>\n                <action android:name="android.intent.action.VIEW" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <category android:name="android.intent.category.BROWSABLE" />\n                <data android:scheme="${N.scheme}" />\n            </intent-filter>`, "the app's first screen");
  if (N.androidPushIcon) m = must(m, "</application>", `    <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/${N.androidPushIcon}" />\n    </application>`, "the application");
  if (!plain && fs.existsSync("native/android/java")) {
    for (const f of fs.readdirSync("native/android/java")) if (/\.java$/.test(f)) fs.cpSync("native/android/java/" + f, J + f);
    if (N.androidPip) m = must(m, 'android:name=".MainActivity"', 'android:name=".MainActivity"\n            android:supportsPictureInPicture="true"\n            android:resizeableActivity="true"', "the app's screen");
    for (const w of N.androidWidgets || []) m = must(m, "</application>", `    <receiver android:name=".${w}Widget" android:exported="false" android:label="@string/w_${w.toLowerCase()}">\n            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>\n            <meta-data android:name="android.appwidget.provider" android:resource="@xml/widget_${w.toLowerCase()}_info" />\n        </receiver>\n    </application>`, "the application");
  }
  wr(F, m);
  console.log("Android project ready: " + CAP.appName + " " + N.version + " (" + build + ")");
} else throw new Error("ios or android?");

# Adds the widgets (native/ios/Widgets) to the iPhone project as its own part, and a shared "App" scheme to build with.
#   ruby tools/ios_widgets.rb [name of the widgets part]
require "xcodeproj"
require "json"
name = ARGV[0]
path = "ios/App/App.xcodeproj"
project = Xcodeproj::Project.open(path)
app = project.targets.find { |t| t.name == "App" }
if name && !name.empty?
  main = app.build_configurations.first.build_settings
  ext = project.new_target(:app_extension, name, :ios, "17.0")
  group = project.main_group.new_group(name, "../../native/ios/Widgets")
  Dir["native/ios/Widgets/*.swift"].sort.each { |f| ext.add_file_references([group.new_file(File.basename(f))]) }
  ext.build_configurations.each do |c|
    c.build_settings.merge!(
      "PRODUCT_NAME" => "$(TARGET_NAME)", "PRODUCT_BUNDLE_IDENTIFIER" => JSON.parse(File.read("capacitor.config.json"))["appId"] + ".widgets",
      "INFOPLIST_FILE" => "../../native/ios/Widgets/Info.plist", "GENERATE_INFOPLIST_FILE" => "NO", "SWIFT_VERSION" => "5.0", "IPHONEOS_DEPLOYMENT_TARGET" => "17.0",
      "TARGETED_DEVICE_FAMILY" => "1", "SKIP_INSTALL" => "YES", "APPLICATION_EXTENSION_API_ONLY" => "YES", "CODE_SIGN_STYLE" => "Automatic",
      "MARKETING_VERSION" => main["MARKETING_VERSION"], "CURRENT_PROJECT_VERSION" => main["CURRENT_PROJECT_VERSION"],
      "LD_RUNPATH_SEARCH_PATHS" => "$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"
    )
  end
  app.add_dependency(ext)
  embed = app.new_copy_files_build_phase("Embed Foundation Extensions")
  embed.symbol_dst_subfolder_spec = :plug_ins
  embed.add_file_reference(ext.product_reference).settings = { "ATTRIBUTES" => ["RemoveHeadersOnCopy"] }
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(app)
scheme.set_launch_target(app)
scheme.save_as(path, "App", true)
puts "Scheme ready" + (name.to_s.empty? ? "" : ", with the widgets")

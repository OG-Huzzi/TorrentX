class Torrentx < Formula
  desc "Find any film or show from your terminal, and actually download it"
  homepage "https://github.com/TheOGHuzzi/TorrentX"
  url "https://registry.npmjs.org/torrentx/-/torrentx-0.4.6.tgz"
  sha256 "UPDATE_AFTER_NPM_PUBLISH_0_4_6"
  license "MIT"

  depends_on "node"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink Dir["#{libexec}/bin/*"]
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/torrentx --version")
  end
end

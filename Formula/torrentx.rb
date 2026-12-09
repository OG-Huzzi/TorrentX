class Torrentx < Formula
  desc "Find any film or show from your terminal, and actually download it"
  homepage "https://github.com/TheOGHuzzi/TorrentX"
  url "https://registry.npmjs.org/torrentx/-/torrentx-0.4.6.tgz"
  sha256 "f386fb9501ef9a0fcbf51d0707a4f7a923c7216b2f7eb19cb4d35766baaa900e"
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

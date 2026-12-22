interface Env {
  ASSETS: Fetcher;
}

interface GithubAsset {
  name: string;
  browser_download_url: string;
}

interface GithubRelease {
  tag_name: string;
  html_url: string;
  assets: GithubAsset[];
}

const REPO = 'michaelThaboMahumba/CutCube';
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;

type Platform = 'windows' | 'macos' | 'linux' | 'unknown';

function detectPlatform(userAgent: string): Platform {
  const value = userAgent.toLowerCase();
  if (value.includes('windows')) return 'windows';
  if (value.includes('mac os') || value.includes('macintosh')) return 'macos';
  if (value.includes('linux') || value.includes('x11')) return 'linux';
  return 'unknown';
}

function pickAsset(assets: GithubAsset[], platform: Platform): GithubAsset | undefined {
  const byExtension = (extensions: string[]) =>
    assets.find((asset) => {
      const name = asset.name.toLowerCase();
      return extensions.some((extension) => name.endsWith(extension));
    });

  switch (platform) {
    case 'windows':
      return byExtension(['.msi', '.exe']);
    case 'linux':
      return byExtension(['.appimage', '.deb']);
    case 'macos':
      // Apple Silicon and Intel builds are separate .dmg files and the browser
      // cannot reliably tell them apart, so send macOS to the release page.
      return undefined;
    default:
      return undefined;
  }
}

async function latestRelease(): Promise<GithubRelease | null> {
  try {
    const response = await fetch(API_URL, {
      headers: {
        'User-Agent': 'cutcube-downloads',
        Accept: 'application/vnd.github+json',
      },
      cf: { cacheTtl: 300, cacheEverything: true },
    } as RequestInit);
    if (!response.ok) return null;
    return (await response.json()) as GithubRelease;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/download') {
      const platform = detectPlatform(request.headers.get('user-agent') ?? '');
      const release = await latestRelease();
      const asset = release ? pickAsset(release.assets, platform) : undefined;

      if (asset) return Response.redirect(asset.browser_download_url, 302);
      return Response.redirect(release?.html_url ?? RELEASES_URL, 302);
    }

    if (url.pathname === '/api/platform') {
      const platform = detectPlatform(request.headers.get('user-agent') ?? '');
      return Response.json({ platform, releases: RELEASES_URL });
    }

    return env.ASSETS.fetch(request);
  },
};

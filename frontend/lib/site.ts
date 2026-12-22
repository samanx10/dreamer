// Single source of truth for the site origin. Reads NEXT_PUBLIC_SITE_URL
// (set to your own dashboard URL, see .env.deploy.example) because this is
// a self-hosted build that anyone runs under their own domain.
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
export const SITE_NAME = "Dreamer";

export const SITE_TAGLINE = "Push Code. Get a URL.";

/** The public, open-source repository. */
export const SITE_REPO_URL = "https://github.com/samanx10/dreamer";

export const SITE_AUTHOR = { name: "Saman Pandey", url: "https://github.com/samanx10" };

// Short and factual: reused in the page metadata and llms.txt.
export const SITE_DESCRIPTION =
  "Dreamer is a self-hosted deploy platform. Connect a GitHub repository and every deploy is built and live at a URL on your own server, with no cloud provider account needed.";

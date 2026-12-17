import { CloudflareFlux2KleinProvider } from "./cloudflareFlux2Klein.js";
import { LocalHttpProvider } from "./localHttp.js";
import { CloudflareVideoProvider } from "./cloudflareVideo.js";
import { AgnesVideoProvider } from "./agnesVideo.js";

export function getProvider() {
  // Default provider. Modular so others can be added later.
  const name = (process.env.AI_PROVIDER || "cloudflare").toLowerCase();
  switch (name) {
    case "cloudflare":
      return new CloudflareFlux2KleinProvider();
    case "local":
    case "local-http":
      return new LocalHttpProvider();
    default: {
      const err = new Error(`Unknown AI provider: ${name}`);
      err.statusCode = 400;
      err.safeMessage = `Unknown AI provider "${name}". Supported providers: cloudflare, local.`;
      throw err;
    }
  }
}

export function getVideoProvider() {
  const name = (process.env.AI_VIDEO_PROVIDER || "cloudflare").toLowerCase();
  switch (name) {
    case "cloudflare":
      return new CloudflareVideoProvider();
    case "agnes":
      return new AgnesVideoProvider();
    default: {
      const err = new Error(`Unknown video AI provider: ${name}`);
      err.statusCode = 400;
      err.safeMessage = `Unknown video AI provider "${name}". Supported providers: cloudflare, agnes.`;
      throw err;
    }
  }
}

export function getProviderStatus() {
  const provider = safeGetProvider();
  if (!provider) {
    return {
      configured: false,
      provider: process.env.AI_PROVIDER || "cloudflare",
      message: "AI provider is not configured.",
    };
  }
  return provider.getStatus();
}

export function getVideoProviderStatus() {
  const provider = safeGetVideoProvider();
  if (!provider) {
    return {
      configured: false,
      provider: process.env.AI_VIDEO_PROVIDER || "cloudflare",
      message: "Video AI provider is not configured.",
    };
  }
  return provider.getStatus();
}

function safeGetProvider() {
  try {
    return getProvider();
  } catch {
    return null;
  }
}

function safeGetVideoProvider() {
  try {
    return getVideoProvider();
  } catch {
    return null;
  }
}

import { getProvider, getVideoProvider } from "./providers/index.js";

export async function editImage({ imageBuffer, mimeType, referenceImageBuffer, referenceMimeType, prompt, options }) {
  const provider = getProvider();
  return provider.editImage({ imageBuffer, mimeType, referenceImageBuffer, referenceMimeType, prompt, options });
}

export async function generateVideo({ imageBuffer, mimeType, prompt, options }) {
  const provider = getVideoProvider();
  return provider.generateVideo({ imageBuffer, mimeType, prompt, options });
}

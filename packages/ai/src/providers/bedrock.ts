import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import type { GenerationConfig } from "@myllabus/config";
const credentials = fromNodeProviderChain();
export function bedrock(config: GenerationConfig) {
  return createAmazonBedrock({
    region: config.AWS_REGION,
    credentialProvider: credentials,
  });
}

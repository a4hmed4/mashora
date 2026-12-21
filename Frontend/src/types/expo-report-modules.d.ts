declare module "expo-print" {
  export function printToFileAsync(options: { html: string; base64?: boolean }): Promise<{ uri: string; numberOfPages?: number; base64?: string }>;
  export function printAsync(options: { html: string }): Promise<void>;
}

declare module "expo-sharing" {
  export function shareAsync(url: string, options?: { mimeType?: string; UTI?: string; dialogTitle?: string }): Promise<void>;
}

declare module "react-native-svg";

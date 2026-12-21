import * as WebBrowser from "expo-web-browser";

/** Open a short-lived private file URL in an in-app browser surface. */
export async function openFileInApp(url: string): Promise<void> {
  await WebBrowser.openBrowserAsync(url, {
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
    toolbarColor: "#102B4E",
    controlsColor: "#FFFFFF",
  });
}

---
name: expo
description: Expo SDK 58 apps here (React Native, Expo Router), previewed as their web build. Screens and navigation, native UI (NativeTabs, Stack headers, @expo/ui) instead of look-alikes, adding packages at SDK 58's versions, what the web preview can't show, and building for phones with EAS. Read before adding screens or packages.
---

# Expo here

The panel shows the app's web build (react-native-web), served by Metro at `/preview` on port 3000. The same code runs on iOS and Android. Keep `experiments.baseUrl` in `app.json`, and `metro.config.js` with `metro.transformer.js`, as they are: together they keep the app working under `/preview`. `noveo/native-tabs.web.jsx` draws `NativeTabs` as iOS's bottom tab bar in the web build; leave it too.

## Screens and navigation (Expo Router)

- Each file in `app/` is a screen: `app/index.jsx` is `/`, `app/settings.jsx` is `/settings`, `app/item/[id].jsx` reads `useLocalSearchParams()`.
- `app/_layout.jsx` wraps them, with a `<Stack />`. Each screen's title goes in the Stack header (`<Stack.Screen options={{ title: "Workout", headerLargeTitle: true }} />`), not in a `Text` at the top of the screen.
- Tabs: a group folder `app/(tabs)/` whose `_layout.jsx` returns `NativeTabs` from `expo-router/unstable-native-tabs` (the `expo-router` guide has the API). Give each icon both names, `<NativeTabs.Trigger.Icon sf="house.fill" md="home" />`: `sf` is iOS's, `md` is Android's and the web preview's. Never build a tab bar from `View`s.
- Navigate with `<Link href="/settings">` or `router.push("/settings")` from `expo-router`. Both keep `/preview`.

## Native UI first

On a phone, these are the platform's own controls: SwiftUI on iOS, Jetpack Compose on Android, with their real gestures and animations. A copy drawn from `View`s never feels the same, so use them whenever one fits.

- Sheets, switches, pickers, sliders, checkboxes, settings rows and form sections: `@expo/ui`'s universal components, imported from `"@expo/ui"` and wrapped in `<Host>` (`BottomSheet` with `isPresented` and `onDismiss`, `Switch`, `Picker`, `Slider`, `List` with `ListItem`, `FieldGroup`). The same code draws a web version in the preview. The `expo-ui` guide lists them.
- Bottom sheets are `BottomSheet` from `@expo/ui`, with `snapPoints={["half", "full"]}` when the sheet should rest at more than one height. A Stack screen with `presentation: "formSheet"` is a native sheet on iOS but shows as a full page in the web preview.
- Stay with the universal `"@expo/ui"` import. `@expo/ui/swift-ui` and `@expo/ui/jetpack-compose` run on one platform each and draw nothing on the web; use them only in a `components/*.ios.jsx` / `*.android.jsx` pair, with a universal fallback.
- Icons: `SymbolView` from `expo-symbols` with `name={{ ios: "heart.fill", android: "favorite", web: "favorite" }}`.
- Motion and gestures: the `expo-animation` guide (Reanimated, at SDK 58's version).

## Around it, React Native

- No HTML tags and no CSS files. Use `View`, `Text` (all text lives in one), `Pressable`, `ScrollView`, `FlatList` (long lists), `TextInput` (ordinary text fields), `Image`, with inline styles or `StyleSheet.create`.
- Layout is flexbox with `flexDirection: "column"` by default. Sizes are numbers (density-independent pixels), not strings with units. Give a `TextInput` in a row `flex: 1` and `minWidth: 0` so it can't push past the screen.
- Stack headers and tabs keep clear of the notch and home bar. A screen without either uses `SafeAreaView` from `react-native-safe-area-context`.
- Light and dark: `useColorScheme()`.
- Check it at phone width first: that's where it will be used.

## Packages

- Add Expo and React Native packages at the version SDK 58 lists for them. A newer major of a native package usually breaks on phones even when the web preview works.
- Pure JavaScript packages are fine at any version.
- `@expo/ui` and `expo-symbols` are already in the starter.
- Native-only modules (camera, sensors, notifications, haptics) do nothing, or throw, in the web preview. Guard them with `Platform.OS !== "web"` and tell the person to try those parts on a phone.

## Data

- On the device: `expo-sqlite` or `@react-native-async-storage/async-storage` (add at SDK 58's versions).
- From a server: `fetch` an API. An Expo app has no server of its own here; API routes need an Expo server deployment.

## Images

Save under `assets/images/` and load with `require` and a relative path: `<Image source={require("../assets/images/hero.jpg")} style={{ width: 320, height: 200 }} />`. A remote image needs a `{ uri }` source and an explicit size.

## On a phone, and in the stores

- Expo Go can't reach this preview: it runs in the browser tab, not on the network.
- App Store and Google Play builds run on EAS Build from the person's own Expo account (`eas build`). The "Expo" connection, if the person adds it in Settings → Connections, signs in to that account and brings Expo's own tools.

## Checking an API

`search_docs` searches this framework's docs, indexed in the tab: start there. Then:

1. Every Expo package's docs as one index: `https://docs.expo.dev/llms.txt`; a package's page: `https://docs.expo.dev/versions/latest/sdk/<name>/`; Expo Router: `https://docs.expo.dev/router/introduction/`.
2. The types that ship with this version: `node_modules/expo-router/build/index.d.ts`, and each package's `build/*.d.ts`.
3. React: `search_docs`.

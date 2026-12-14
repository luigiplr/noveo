---
name: expo
description: Expo SDK 58 apps here (React Native, Expo Router), previewed as their web build. Screens and navigation, React Native UI instead of HTML, adding packages at SDK 58's versions, what the web preview can't show, and building for phones with EAS. Read before adding screens or packages.
---

# Expo here

The panel shows the app's web build (react-native-web), served by Metro at `/preview` on port 3000. The same code runs on iOS and Android. Keep `experiments.baseUrl` in `app.json`, and `metro.config.js` with `metro.transformer.js`, as they are: together they keep the app working under `/preview`.

## Screens and navigation (Expo Router)

- Each file in `app/` is a screen: `app/index.jsx` is `/`, `app/settings.jsx` is `/settings`, `app/item/[id].jsx` reads `useLocalSearchParams()`.
- `app/_layout.jsx` wraps them, with a `<Stack />`. Tabs: a group folder `app/(tabs)/` whose `_layout.jsx` returns `<Tabs />`.
- Navigate with `<Link href="/settings">` or `router.push("/settings")` from `expo-router`. Both keep `/preview`.

## UI is React Native

- No HTML tags and no CSS files. Use `View`, `Text` (all text lives in one), `Pressable`, `ScrollView`, `FlatList` (long lists), `TextInput`, `Image` and `StyleSheet.create`.
- Layout is flexbox with `flexDirection: "column"` by default. Sizes are numbers (density-independent pixels), not strings with units.
- Respect the notch and home bar: wrap screens in `SafeAreaView` from `react-native-safe-area-context`.
- Light and dark: `useColorScheme()`.
- Icons: `@expo/vector-icons` (add it at SDK 58's version).
- Check it at phone width first: that's where it will be used.

## Packages

- Add Expo and React Native packages at the version SDK 58 lists for them. A newer major of a native package usually breaks on phones even when the web preview works.
- Pure JavaScript packages are fine at any version.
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

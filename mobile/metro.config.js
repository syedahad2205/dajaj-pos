const path = require('path');
const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * Custom resolver: redirect `firebase/auth` to the React Native bundle
 * so that `getReactNativePersistence` and Hermes-compatible classes are used.
 */
const config = {
  // repo-root shared/ holds business logic used by both the web app and this app.
  watchFolders: [path.resolve(__dirname, '..', 'shared')],
  resolver: {
    // shared/ has no node_modules of its own — resolve its imports from the app's.
    nodeModulesPaths: [path.resolve(__dirname, 'node_modules')],
    resolverMainFields: ['react-native', 'browser', 'main'],
    extraNodeModules: {
      // Redirect firebase/auth to the RN-specific entry point
      // so getReactNativePersistence is available and classes work under Hermes
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);

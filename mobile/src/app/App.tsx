/**
 * Root app component (Task 30.1 — final wiring).
 *
 * Provider nesting order (outer → inner):
 *   ErrorBoundary → QueryProvider → AuthProvider → ConnectivityProvider → RootNavigator
 *
 * This is the only place Daily Closing is a "special case" in the app shell —
 * AppNavigator iterates REGISTERED_MODULES for tabs, not hard-coded screens (Task 30.2).
 */
import React from 'react';
import { StatusBar, View } from 'react-native';
import { colors } from '@/core/ui/theme/colors';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/core/logging/ErrorBoundary';
import { installGlobalErrorHandlers } from '@/core/logging/errorLogStore';
import { logger } from '@/core/logging/logger';
import { QueryProvider } from '@/app/providers/QueryProvider';
import { AuthProvider } from '@/app/providers/AuthProvider';
import { ConnectivityProvider } from '@/app/providers/ConnectivityProvider';
import { RootNavigator } from '@/navigation/RootNavigator';
import { GlobalLoadingOverlay } from '@/core/ui/components/GlobalLoadingOverlay';

// Install once before rendering (Requirement 17.1 — global unhandled rejection capture)
installGlobalErrorHandlers();

logger.info('app', 'App started');

export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <QueryProvider>
          {/* GlobalLoadingOverlay must be inside QueryProvider to access query/mutation state */}
          <View style={{ flex: 1 }}>
            {/* One app-wide status bar: dark icons on the cream page background (Android
                otherwise shows light icons until a screen sets its own). */}
            <StatusBar barStyle="dark-content" backgroundColor={colors.pageBg} />
            <AuthProvider>
              <ConnectivityProvider>
                <RootNavigator />
              </ConnectivityProvider>
            </AuthProvider>
            <GlobalLoadingOverlay />
          </View>
        </QueryProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

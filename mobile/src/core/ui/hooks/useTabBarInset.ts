import { useContext } from 'react';
import { BottomTabBarHeightContext } from 'react-native-bottom-tabs';

/**
 * Space taken by the floating native iOS tab bar, which draws over screen
 * content. 0 outside native tabs (Android uses JS tabs that sit below content).
 */
export function useTabBarInset(): number {
  return useContext(BottomTabBarHeightContext) ?? 0;
}

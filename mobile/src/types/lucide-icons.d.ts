/**
 * Per-icon imports of lucide-react-native (ISC), so the bundle carries only the
 * icons we use instead of the whole ~1,600-icon barrel.
 */
declare module 'lucide-react-native/dist/cjs/icons/*' {
  import type { LucideIcon } from 'lucide-react-native';
  const Icon: LucideIcon;
  export default Icon;
}

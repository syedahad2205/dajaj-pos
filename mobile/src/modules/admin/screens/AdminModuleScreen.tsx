/** Hosts one native admin module (picked by key) inside the root stack. */
import React from 'react';
import { Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { moduleByKey } from '@/modules/admin/registry';
import type { RootStackParamList } from '@/navigation/AppNavigator';

export function AdminModuleScreen({ route }: NativeStackScreenProps<RootStackParamList, 'AdminModule'>) {
  const Screen = moduleByKey(route.params.key)?.screen;
  return Screen ? <Screen /> : <Text style={{ padding: 16 }}>Not available yet.</Text>;
}

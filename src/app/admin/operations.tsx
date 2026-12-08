import React, { useEffect, useRef } from 'react';
import { Platform, Text } from 'react-native';
import { AppShell } from '../../components/AppShell';
import { useAuth } from '../../state/AuthContext';

export default function OperationsScreen() {
  const { session, access } = useAuth();
  const frame = useRef<HTMLIFrameElement>(null);
  const token = access?.status === 'active' && access.is_admin ? session?.access_token : undefined;
  const enabled = Platform.OS === 'web' && process.env.EXPO_PUBLIC_OPERATIONS_ENABLED === 'true';

  useEffect(() => {
    if (!enabled || !token) return;
    const sync = () => frame.current?.contentWindow?.postMessage(
      { type: 'kaamsetu-operations-session', token }, window.location.origin,
    );
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow &&
          event.data?.type === 'kaamsetu-operations-ready') sync();
    };
    window.addEventListener('message', onMessage);
    sync();
    return () => window.removeEventListener('message', onMessage);
  }, [enabled, token]);

  return <AppShell role="Admin" title="Business Operations" subtitle="Employer leads, content and approvals">
    {enabled && token
      ? React.createElement('iframe', {
        ref: frame,
        title: 'KaamSetu founder dashboard',
        src: '/ops-service/',
        style: { width: '100%', height: '75vh', minHeight: 480, border: 0 },
      })
      : <Text>Business Operations is available on the website once the service is connected.</Text>}
  </AppShell>;
}

import { Platform } from 'react-native';

export const colors = {
  ink: '#191E2B', inkSoft: '#535B6B', cream: '#F8F8FA', surface: '#FFFFFF',
  teal: '#24584C', tealDark: '#19463B', tealPale: '#E7F2ED', saffron: '#D8B475',
  saffronPale: '#F8EDD8', coral: '#B74C61', line: '#E1E5EB', muted: '#F0F2F5',
  success: '#247257', danger: '#AF3852', navy: '#151D2A', cyan: '#6CAEA3',
};

export const displayFont = Platform.select({ web: 'Georgia, serif', android: 'serif', ios: 'Georgia', default: 'serif' });
export const gradients = {
  brand: ['#397465', '#204B41'] as const,
  dark: ['#151D2A', '#223345', '#25463E'] as const,
  brass: ['#AA7E42', '#E9C78C'] as const,
};

export const radius = { sm: 12, md: 18, lg: 26, pill: 999 };

export const shadow = {
  shadowColor: '#182839', shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.06, shadowRadius: 12, elevation: 2,
};

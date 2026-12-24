import React from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { persistOptions, queryClient, queryPersister } from '../lib/queryClient';
import { ConfirmProvider } from '../../components/ConfirmDialog';
import { AuthProvider } from './AuthContext';
import { LinksProvider } from './LinksContext';
import { CategoriesProvider } from './CategoriesContext';
import { ConfigProvider } from './ConfigContext';

const Providers = ({ children }: { children: React.ReactNode }) => (
  <ConfirmProvider>
    <AuthProvider>
      <ConfigProvider>
        <LinksProvider>
          <CategoriesProvider>{children}</CategoriesProvider>
        </LinksProvider>
      </ConfigProvider>
    </AuthProvider>
  </ConfirmProvider>
);

export function AppProvider({ children }: { children: React.ReactNode }) {
  if (!queryPersister) {
    return (
      <QueryClientProvider client={queryClient}>
        <Providers>{children}</Providers>
      </QueryClientProvider>
    );
  }
  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <Providers>{children}</Providers>
    </PersistQueryClientProvider>
  );
}

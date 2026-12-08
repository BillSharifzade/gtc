import { Suspense } from 'react';
import Admin from '@/components/admin/Admin';

// Every address under /admin is the same client application; it reads the address itself.
export default function AdminPage() {
  return (
    <Suspense fallback={null}>
      <Admin />
    </Suspense>
  );
}

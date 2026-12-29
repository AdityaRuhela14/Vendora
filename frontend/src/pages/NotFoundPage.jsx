import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Button, EmptyState } from '../components/ui';

export default function NotFoundPage() {
  return (
    <div className="container-page py-20">
      <div className="card mx-auto max-w-2xl px-6 py-12">
        <EmptyState
          icon={Compass}
          title="This page wandered off"
          description="The link may be outdated, or the page may have moved. Let’s get you back to something good."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button as={Link} to="/">
                Back to home
              </Button>
              <Button as={Link} to="/products" variant="secondary">
                Browse products
              </Button>
            </div>
          }
        />
        <p className="mt-2 text-center font-display text-7xl font-semibold text-forest-900/10" aria-hidden="true">
          404
        </p>
      </div>
    </div>
  );
}

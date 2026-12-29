import { useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { GuestOnly, ProtectedRoute } from './components/RouteGuards';
import SiteLayout from './components/SiteLayout';
import DashboardLayout from './components/DashboardLayout';
import AccountLayout from './components/AccountLayout';
import Toaster from './components/Toaster';

// Public / storefront
import HomePage from './pages/HomePage';
import ProductsPage from './pages/ProductsPage';
import ProductDetailPage from './pages/ProductDetailPage';
import VendorsPage from './pages/VendorsPage';
import VendorStorePage from './pages/VendorStorePage';
import CartPage from './pages/CartPage';
import CheckoutPage from './pages/CheckoutPage';
import SellPage from './pages/SellPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import NotFoundPage from './pages/NotFoundPage';
import NotificationsPage from './pages/NotificationsPage';

// Customer account
import ProfilePage from './pages/account/ProfilePage';
import AddressesPage from './pages/account/AddressesPage';
import ReviewsPage from './pages/account/ReviewsPage';
import OrdersPage from './pages/OrdersPage';
import OrderDetailPage from './pages/OrderDetailPage';

// Vendor console
import VendorGate from './pages/vendor/VendorGate';
import VendorOverviewPage from './pages/vendor/VendorOverviewPage';
import VendorProductsPage from './pages/vendor/VendorProductsPage';
import VendorProductFormPage from './pages/vendor/VendorProductFormPage';
import VendorInventoryPage from './pages/vendor/VendorInventoryPage';
import VendorOrdersPage from './pages/vendor/VendorOrdersPage';
import VendorProfilePage from './pages/vendor/VendorProfilePage';

// Admin console
import AdminOverviewPage from './pages/admin/AdminOverviewPage';
import AdminApplicationsPage from './pages/admin/AdminApplicationsPage';
import AdminVendorsPage from './pages/admin/AdminVendorsPage';
import AdminProductsPage from './pages/admin/AdminProductsPage';
import AdminCategoriesPage from './pages/admin/AdminCategoriesPage';
import AdminReviewsPage from './pages/admin/AdminReviewsPage';
import AdminOrdersPage from './pages/admin/AdminOrdersPage';
import AdminOrderDetailPage from './pages/admin/AdminOrderDetailPage';
import AdminRefundsPage from './pages/admin/AdminRefundsPage';
import AdminDisputesPage from './pages/admin/AdminDisputesPage';
import AdminCouponsPage from './pages/admin/AdminCouponsPage';
import AdminUsersPage from './pages/admin/AdminUsersPage';
import AdminAuditPage from './pages/admin/AdminAuditPage';
import AdminSettingsPage from './pages/admin/AdminSettingsPage';

export default function App() {
  const bootstrap = useAuthStore((state) => state.bootstrap);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  return (
    <Routes>
      {/* Storefront + customer account share the public site chrome */}
      <Route element={<SiteLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/:slug" element={<ProductDetailPage />} />
        <Route path="/vendors" element={<VendorsPage />} />
        <Route path="/vendors/:slug" element={<VendorStorePage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/sell" element={<SellPage />} />
        <Route
          path="/checkout"
          element={
            <ProtectedRoute roles={['customer']}>
              <CheckoutPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/login"
          element={
            <GuestOnly>
              <LoginPage />
            </GuestOnly>
          }
        />
        <Route
          path="/register"
          element={
            <GuestOnly>
              <RegisterPage />
            </GuestOnly>
          }
        />

        <Route
          path="/account"
          element={
            <ProtectedRoute>
              <AccountLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<ProfilePage />} />
          <Route path="addresses" element={<AddressesPage />} />
          <Route path="reviews" element={<ReviewsPage />} />
        </Route>

        <Route
          path="/notifications"
          element={
            <ProtectedRoute>
              <NotificationsPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/orders"
          element={
            <ProtectedRoute roles={['customer']}>
              <OrdersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/orders/:id"
          element={
            <ProtectedRoute roles={['customer']}>
              <OrderDetailPage />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/* Vendor studio */}
      <Route
        path="/vendor"
        element={
          <ProtectedRoute roles={['vendor']}>
            <DashboardLayout variant="vendor" />
            <Toaster />
          </ProtectedRoute>
        }
      >
        <Route element={<VendorGate />}>
          <Route index element={<VendorOverviewPage />} />
          <Route path="products" element={<VendorProductsPage />} />
          <Route path="products/new" element={<VendorProductFormPage />} />
          <Route path="products/:id" element={<VendorProductFormPage />} />
          <Route path="inventory" element={<VendorInventoryPage />} />
          <Route path="orders" element={<VendorOrdersPage />} />
          <Route path="profile" element={<VendorProfilePage />} />
        </Route>
      </Route>

      {/* Admin console */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute roles={['admin']}>
            <DashboardLayout variant="admin" />
            <Toaster />
          </ProtectedRoute>
        }
      >
        <Route index element={<AdminOverviewPage />} />
        <Route path="vendor-applications" element={<AdminApplicationsPage />} />
        <Route path="vendors" element={<AdminVendorsPage />} />
        <Route path="products" element={<AdminProductsPage />} />
        <Route path="categories" element={<AdminCategoriesPage />} />
        <Route path="reviews" element={<AdminReviewsPage />} />
        <Route path="orders" element={<AdminOrdersPage />} />
        <Route path="orders/:id" element={<AdminOrderDetailPage />} />
        <Route path="refunds" element={<AdminRefundsPage />} />
        <Route path="disputes" element={<AdminDisputesPage />} />
        <Route path="coupons" element={<AdminCouponsPage />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="audit" element={<AdminAuditPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

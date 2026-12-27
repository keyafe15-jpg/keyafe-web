import { createBrowserRouter, Navigate } from "react-router-dom";
import { AdminLayout } from "@/layouts/AdminLayout";
import { DashboardPage } from "@/pages/DashboardPage";
import { LoginPage } from "@/pages/LoginPage";
import { ResetPasswordPage } from "@/pages/ResetPasswordPage";
import { StubPage } from "@/pages/StubPage";
import { QuotesListPage } from "@/pages/quotes/QuotesListPage";
import { ReviewsListPage } from "@/pages/reviews/ReviewsListPage";
import { ProductsListPage } from "@/pages/products/ProductsListPage";
import { ProductFormPage } from "@/pages/products/ProductFormPage";
import { FlavoursPage } from "@/pages/flavours/FlavoursPage";
import { CakeSizesPage } from "@/pages/cake-sizes/CakeSizesPage";
import { CategoriesPage } from "@/pages/categories/CategoriesPage";
import { DepartmentsPage } from "@/pages/departments/DepartmentsPage";
import { ToppingsPage } from "@/pages/toppings/ToppingsPage";
import { AddonsPage } from "@/pages/addons/AddonsPage";
import { TagsPage } from "@/pages/tags/TagsPage";
import { OrdersListPage } from "@/pages/orders/OrdersListPage";
import { OrderDetailPage } from "@/pages/orders/OrderDetailPage";
import { OrderLinksListPage } from "@/pages/order-links/OrderLinksListPage";
import { OrderLinkFormPage } from "@/pages/order-links/OrderLinkFormPage";
import { OfflineOrderDirectFormPage } from "@/pages/order-links/OfflineOrderDirectFormPage";
import { DeliveryPincodesPage } from "@/pages/delivery/DeliveryPincodesPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { AnnouncementPage } from "@/pages/AnnouncementPage";
import { HeroSlidesPage } from "@/pages/HeroSlidesPage";
import { HighlightsPage } from "@/pages/HighlightsPage";
import { StoreHoursPage } from "@/pages/store/StoreHoursPage";
import { CouponsPage } from "@/pages/coupons/CouponsPage";
import { CustomersListPage } from "@/pages/customers/CustomersListPage";
import { UsersRolesPage } from "@/pages/staff/UsersRolesPage";
import { RequirePermission } from "@/components/nav/RequirePermission";
import { StallSalesPage } from "@/pages/stall/StallSalesPage";
import { StallMenuPage } from "@/pages/stall/StallMenuPage";
import { VendorsListPage } from "@/pages/vendors/VendorsListPage";
import { VendorDetailPage } from "@/pages/vendors/VendorDetailPage";
import { ExpensesListPage } from "@/pages/expenses/ExpensesListPage";
import { ExpenseFormPage } from "@/pages/expenses/ExpenseFormPage";
import { PurchaseFormPage } from "@/pages/expenses/PurchaseFormPage";
import { BuyItemsListPage } from "@/pages/items/BuyItemsListPage";
import { BuyItemDetailPage } from "@/pages/items/BuyItemDetailPage";
import { RecipesListPage } from "@/pages/recipes/RecipesListPage";
import { RecipeFormPage } from "@/pages/recipes/RecipeFormPage";
import { RecipeDetailPage } from "@/pages/recipes/RecipeDetailPage";
import { PayoutsListPage } from "@/pages/payouts/PayoutsListPage";
import { PayoutFormPage } from "@/pages/payouts/PayoutFormPage";
import { PayoutOutletsPage } from "@/pages/payouts/PayoutOutletsPage";

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/reset-password", element: <ResetPasswordPage /> },
  {
    path: "/",
    element: <AdminLayout />,
    children: [
      {
        element: <RequirePermission />,
        children: [
          { index: true, element: <DashboardPage /> },
          {
            path: "orders",
            element: <OrdersListPage />,
          },
          {
            path: "orders/:idOrNumber",
            element: <OrderDetailPage />,
          },
          {
            path: "offline-orders",
            element: <OrderLinksListPage />,
          },
          {
            path: "offline-orders/new",
            element: <OfflineOrderDirectFormPage />,
          },
          {
            path: "offline-orders/place",
            element: <Navigate to="/offline-orders/new" replace />,
          },
          {
            path: "offline-orders/:id/edit",
            element: <OrderLinkFormPage />,
          },
          {
            path: "stall",
            element: <StallSalesPage />,
          },
          {
            path: "stall/days",
            element: <Navigate to="/stall?tab=history" replace />,
          },
          {
            path: "stall/menu",
            element: <StallMenuPage />,
          },
          {
            path: "quotes",
            element: <QuotesListPage />,
          },
          {
            path: "reviews",
            element: <ReviewsListPage />,
          },
          {
            path: "products",
            element: <ProductsListPage />,
          },
          {
            path: "products/new",
            element: <ProductFormPage />,
          },
          {
            path: "products/:id",
            element: <ProductFormPage />,
          },
          {
            path: "stores",
            element: <DepartmentsPage />,
          },
          {
            path: "categories",
            element: <CategoriesPage />,
          },
          {
            path: "flavours",
            element: <FlavoursPage />,
          },
          {
            path: "cake-sizes",
            element: <CakeSizesPage />,
          },
          {
            path: "toppings",
            element: <ToppingsPage />,
          },
          {
            path: "addons",
            element: <AddonsPage />,
          },
          {
            path: "tags",
            element: <TagsPage />,
          },
          {
            path: "same-day",
            element: <StoreHoursPage />,
          },
          {
            path: "same-day-categories",
            element: (
              <StubPage title="Same-Day Categories" subtitle="Ready-to-grab menu structure." />
            ),
          },
          {
            path: "hero-slides",
            element: <HeroSlidesPage />,
          },
          {
            path: "highlights",
            element: <HighlightsPage />,
          },
          {
            path: "announcement",
            element: <AnnouncementPage />,
          },
          {
            path: "coupons",
            element: <CouponsPage />,
          },
          {
            path: "delivery",
            element: <DeliveryPincodesPage />,
          },
          {
            path: "vendors",
            element: <VendorsListPage />,
          },
          {
            path: "vendors/new",
            element: <VendorDetailPage />,
          },
          {
            path: "vendors/:id",
            element: <VendorDetailPage />,
          },
          {
            path: "expenses",
            element: <ExpensesListPage />,
          },
          {
            path: "expenses/new",
            element: <ExpenseFormPage />,
          },
          {
            path: "expenses/new-buy",
            element: <PurchaseFormPage />,
          },
          {
            path: "expenses/buys/:id",
            element: <PurchaseFormPage />,
          },
          {
            path: "expenses/:id",
            element: <ExpenseFormPage />,
          },
          {
            path: "payouts",
            element: <PayoutsListPage />,
          },
          {
            path: "payouts/new",
            element: <PayoutFormPage />,
          },
          {
            path: "payouts/restaurants",
            element: <PayoutOutletsPage />,
          },
          {
            path: "payouts/:id",
            element: <PayoutFormPage />,
          },
          {
            path: "items",
            element: <BuyItemsListPage />,
          },
          {
            path: "items/:id",
            element: <BuyItemDetailPage />,
          },
          {
            path: "recipes",
            element: <RecipesListPage />,
          },
          {
            path: "recipes/new",
            element: <RecipeFormPage />,
          },
          {
            path: "recipes/:id",
            element: <RecipeDetailPage />,
          },
          {
            path: "recipes/:id/edit",
            element: <RecipeFormPage />,
          },
          {
            path: "customers",
            element: <CustomersListPage />,
          },
          {
            path: "users",
            element: <UsersRolesPage />,
          },
          {
            path: "settings",
            element: <SettingsPage />,
          },
        ],
      },
    ],
  },
]);

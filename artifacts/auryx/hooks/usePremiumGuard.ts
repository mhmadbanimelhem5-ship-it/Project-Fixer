import { useCallback, useEffect, useState } from 'react';
import Purchases from 'react-native-purchases';
import { useRouter } from 'expo-router';
import { useUser } from '@clerk/expo';

export type PremiumFeature =
  | 'secrets_limit'
  | 'add_guardian'
  | 'legacy_setup'
  | 'decoy_vault'
  | 'emergency_mode';

export function usePremiumGuard() {
  const router = useRouter();
  const { user } = useUser();
  // ← علم المراجع: يُضبط خادميًا فقط (Clerk publicMetadata).
  // العميل لا يستطيع كتابة publicMetadata ⇒ غير قابل للتزوير من التطبيق.
  const isReviewer =
    (user?.publicMetadata as Record<string, unknown> | undefined)?.reviewer === true;

  const [isPremium, setIsPremium] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const fetchEntitlements = async () => {
      try {
        const customerInfo = await Purchases.getCustomerInfo();
        const hasAccess = !!customerInfo.entitlements.active['premium'];
        setIsPremium(hasAccess);
      } catch (error) {
        console.warn('[PremiumGuard] Failed to fetch entitlements:', error);
        setIsPremium(false);
      } finally {
        setIsLoading(false);
      }
    };

    fetchEntitlements();

    // (any) نتجاهل اختلاف نوع الإرجاع بين إصدارات RevenueCat نهائياً
    const subscriber: any = Purchases.addCustomerInfoUpdateListener((info: any) => {
      setIsPremium(!!info.entitlements.active['premium']);
    });

    return () => {
      if (typeof subscriber === 'function') subscriber();
      else subscriber?.remove?.();
    };
  }, []);

  const hasPremiumAccess = isPremium || isReviewer;

  const checkAndGate = useCallback(async (feature: PremiumFeature): Promise<boolean> => {
    // ← المراجع: وصول كامل بدون paywall وبدون حد، حتى أثناء تحميل الاشتراك
    if (isReviewer) return true;
    if (isLoading) return false;
    if (isPremium) return true;

    // (as any) يكسر صرامة typed routes على الجوال؛ المسار الفعلي /subscription بدون أقواس
    (router.push as any)({
      pathname: '/subscription',
      params: { source: feature },
    });

    return false;
  }, [router, isPremium, isLoading, isReviewer]);

  return {
    isPremium: hasPremiumAccess,
    isLoading,
    checkAndGate,
    refreshStatus: async () => {
      const info = await Purchases.getCustomerInfo();
      setIsPremium(!!info.entitlements.active['premium']);
    },
  };
}
import { useEffect, useState } from 'react';
import { supabase } from '../api/supabaseClient';

// Silme yetkisi olan yöneticiler (Supabase tarafındaki is_admin() fonksiyonuyla aynı liste olmalı)
export const ADMIN_EMAILS = ['unoteks@gmail.com'];

const check = (session) => ADMIN_EMAILS.includes(String(session?.user?.email || '').toLowerCase());

// Giriş yapan kullanıcı yönetici mi? Silme düğmelerini göstermek için kullanılır.
// Asıl güvenlik veritabanındadır; bu sadece arayüzde düğmeyi gizler.
export function useIsAdmin() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => { if (alive) setAdmin(check(data?.session)); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => { if (alive) setAdmin(check(session)); });
    return () => { alive = false; sub?.subscription?.unsubscribe(); };
  }, []);
  return admin;
}

-- Ejecuta esto en el SQL Editor de Supabase
SELECT 
  au.id,
  au.email,
  au.created_at,
  p.rol,
  p.debe_cambiar_password,
  p.tenant_id
FROM auth.users au
LEFT JOIN public.perfiles p ON p.id = au.id
WHERE au.email = 'TU_EMAIL_AQUI';

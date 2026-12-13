SELECT 
  au.id,
  au.email,
  p.rol,
  p.debe_cambiar_password,
  p.tenant_id
FROM auth.users au
JOIN public.perfiles p ON p.id = au.id
WHERE au.email = 'TU_EMAIL_AQUI';

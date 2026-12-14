-- ============================================
-- ESQUEMA COMPLETO PARA EL GUERRA - SUPABASE
-- Ejecuta esto en el SQL Editor de Supabase
-- ============================================

-- 1. Habilitar extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Tabla de perfiles (extiende auth.users)
CREATE TABLE public.perfiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    rol TEXT NOT NULL DEFAULT 'sala' CHECK (rol IN ('sala', 'admin', 'superadmin')),
    tenant_id TEXT NOT NULL DEFAULT 'el-guerra-granada',
    debe_cambiar_password BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tabla de zonas/salones
CREATE TABLE public.zonas (
    id SERIAL PRIMARY KEY,
    nombre TEXT NOT NULL UNIQUE,
    ambiente TEXT NOT NULL CHECK (ambiente IN ('Interior', 'Exterior')),
    aforo_orientativo INTEGER NOT NULL DEFAULT 0,
    activa BOOLEAN NOT NULL DEFAULT true,
    tenant_id TEXT NOT NULL DEFAULT 'el-guerra-granada',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tabla de cierres de zona por fecha (para modo lluvia)
CREATE TABLE public.cierres_zona (
    id BIGSERIAL PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    fecha DATE NOT NULL,
    zona_nombre TEXT NOT NULL,
    cerrada BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, fecha, zona_nombre)
);

-- 5. Tabla de clientes (CRM)
CREATE TABLE public.clientes (
    id BIGSERIAL PRIMARY KEY,
    telefono TEXT NOT NULL,
    nombre TEXT,
    visitas INTEGER NOT NULL DEFAULT 1,
    zona_favorita TEXT,
    notas TEXT,
    tenant_id TEXT NOT NULL DEFAULT 'el-guerra-granada',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, telefono)
);

-- 6. Tabla de reservas
CREATE TABLE public.reservas (
    id BIGSERIAL PRIMARY KEY,
    fecha DATE NOT NULL,
    turno TEXT NOT NULL CHECK (turno IN ('Mediodía', 'Noche')),
    hora TIME NOT NULL,
    nombre TEXT NOT NULL,
    telefono TEXT NOT NULL,
    personas INTEGER NOT NULL DEFAULT 1,
    zona TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'Confirmada' CHECK (estado IN ('Confirmada', 'Pendiente grupo', 'Cancelada')),
    origen TEXT NOT NULL DEFAULT 'Teléfono' CHECK (origen IN ('Teléfono', 'WhatsApp')),
    confirmada_wa BOOLEAN NOT NULL DEFAULT false,
    notas TEXT,
    tenant_id TEXT NOT NULL DEFAULT 'el-guerra-granada',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Tabla de lista de espera
CREATE TABLE public.lista_espera (
    id BIGSERIAL PRIMARY KEY,
    fecha DATE NOT NULL,
    turno TEXT NOT NULL CHECK (turno IN ('Mediodía', 'Noche')),
    hora TIME NOT NULL,
    nombre TEXT NOT NULL,
    telefono TEXT NOT NULL,
    personas INTEGER NOT NULL DEFAULT 1,
    zona TEXT NOT NULL,
    notas TEXT,
    tenant_id TEXT NOT NULL DEFAULT 'el-guerra-granada',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Tabla de bebidas/stock
CREATE TABLE public.bebidas (
    id BIGSERIAL PRIMARY KEY,
    nombre TEXT NOT NULL,
    ubicacion TEXT NOT NULL,
    cajas INTEGER NOT NULL DEFAULT 0,
    unidad TEXT NOT NULL DEFAULT 'cajas',
    caducidad DATE NOT NULL,
    prioridad_barra BOOLEAN NOT NULL DEFAULT false,
    tenant_id TEXT NOT NULL DEFAULT 'el-guerra-granada',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Función para crear reserva con cliente (RPC)
CREATE OR REPLACE FUNCTION public.crear_reserva_con_cliente(
    p_fecha DATE,
    p_turno TEXT,
    p_hora TIME,
    p_nombre TEXT,
    p_telefono TEXT,
    p_personas INTEGER,
    p_zona TEXT,
    p_notas_reserva TEXT,
    p_notas_crm TEXT
) RETURNS VOID AS $$
DECLARE
    v_cliente_id BIGINT;
BEGIN
    -- Insertar o actualizar cliente
    INSERT INTO public.clientes (telefono, nombre, visitas, zona_favorita, notas, tenant_id)
    VALUES (p_telefono, p_nombre, 1, p_zona, p_notas_crm, 'el-guerra-granada')
    ON CONFLICT (tenant_id, telefono) DO UPDATE SET
        nombre = EXCLUDED.nombre,
        visitas = clientes.visitas + 1,
        zona_favorita = EXCLUDED.zona_favorita,
        notas = COALESCE(NULLIF(EXCLUDED.notas, ''), clientes.notas),
        updated_at = NOW()
    RETURNING id INTO v_cliente_id;

    -- Insertar reserva
    INSERT INTO public.reservas (fecha, turno, hora, nombre, telefono, personas, zona, estado, origen, confirmada_wa, notas, tenant_id)
    VALUES (p_fecha, p_turno, p_hora, p_nombre, p_telefono, p_personas, p_zona, 'Confirmada', 'Teléfono', false, p_notas_reserva, 'el-guerra-granada');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 10. Índices para rendimiento
CREATE INDEX idx_reservas_fecha_turno ON public.reservas (tenant_id, fecha, turno);
CREATE INDEX idx_reservas_zona ON public.reservas (tenant_id, zona);
CREATE INDEX idx_clientes_telefono ON public.clientes (tenant_id, telefono);
CREATE INDEX idx_bebidas_caducidad ON public.bebidas (tenant_id, caducidad);
CREATE INDEX idx_cierres_fecha ON public.cierres_zona (tenant_id, fecha);
CREATE INDEX idx_lista_espera_fecha_turno ON public.lista_espera (tenant_id, fecha, turno);

-- 11. RLS (Row Level Security) - Habilitar en todas las tablas
ALTER TABLE public.perfiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zonas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cierres_zona ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lista_espera ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bebidas ENABLE ROW LEVEL SECURITY;

-- 12. Políticas RLS - Permitir todo para usuarios autenticados (simplificado para desarrollo)
-- NOTA: En producción, restringe por tenant_id y rol

-- Perfiles: usuarios ven su propio perfil
CREATE POLICY "perfiles_select_own" ON public.perfiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "perfiles_update_own" ON public.perfiles FOR UPDATE USING (auth.uid() = id);

-- Zonas: lectura para todos autenticados, escritura solo admin
CREATE POLICY "zonas_select" ON public.zonas FOR SELECT TO authenticated USING (true);
CREATE POLICY "zonas_all_admin" ON public.zonas FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.perfiles WHERE id = auth.uid() AND rol IN ('admin', 'superadmin'))
);

-- Cierres: lectura para todos, escritura para admin
CREATE POLICY "cierres_select" ON public.cierres_zona FOR SELECT TO authenticated USING (true);
CREATE POLICY "cierres_all_admin" ON public.cierres_zona FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.perfiles WHERE id = auth.uid() AND rol IN ('admin', 'superadmin'))
);

-- Clientes: lectura/escritura para sala y admin
CREATE POLICY "clientes_all_sala" ON public.clientes FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.perfiles WHERE id = auth.uid() AND rol IN ('sala', 'admin', 'superadmin'))
);

-- Reservas: lectura/escritura para sala y admin
CREATE POLICY "reservas_all_sala" ON public.reservas FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.perfiles WHERE id = auth.uid() AND rol IN ('sala', 'admin', 'superadmin'))
);

-- Lista espera: lectura/escritura para sala y admin
CREATE POLICY "lista_espera_all_sala" ON public.lista_espera FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.perfiles WHERE id = auth.uid() AND rol IN ('sala', 'admin', 'superadmin'))
);

-- Bebidas: lectura/escritura para sala y admin
CREATE POLICY "bebidas_all_sala" ON public.bebidas FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.perfiles WHERE id = auth.uid() AND rol IN ('sala', 'admin', 'superadmin'))
);

-- 13. Trigger para actualizar updated_at
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_perfiles_updated_at BEFORE UPDATE ON public.perfiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_zonas_updated_at BEFORE UPDATE ON public.zonas FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_clientes_updated_at BEFORE UPDATE ON public.clientes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_reservas_updated_at BEFORE UPDATE ON public.reservas FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_bebidas_updated_at BEFORE UPDATE ON public.bebidas FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 14. Datos iniciales de zonas (opcional)
INSERT INTO public.zonas (nombre, ambiente, aforo_orientativa, activa, tenant_id) VALUES
('La Casona', 'Interior', 130, true, 'el-guerra-granada'),
('Salón Andalucía', 'Interior', 400, true, 'el-guerra-granada'),
('Terraza', 'Exterior', 60, true, 'el-guerra-granada'),
('Los Toneles', 'Exterior', 35, true, 'el-guerra-granada')
ON CONFLICT (nombre) DO NOTHING;

-- 15. Función helper para crear perfil al registrarse (opcional - requiere trigger en auth.users)
-- CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS TRIGGER AS $$
-- BEGIN
--     INSERT INTO public.perfiles (id, email, rol, tenant_id, debe_cambiar_password)
--     VALUES (NEW.id, NEW.email, 'sala', 'el-guerra-granada', true);
--     RETURN NEW;
-- END;
-- $$ LANGUAGE plpgsql SECURITY DEFINER;
--
-- CREATE TRIGGER on_auth_user_created
--     AFTER INSERT ON auth.users
--     FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
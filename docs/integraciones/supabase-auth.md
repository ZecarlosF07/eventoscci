# Configuración de Supabase Auth

La aplicación utiliza correo y contraseña con sesiones SSR mediante `@supabase/ssr`.

## URL Configuration del proyecto alojado

En **Authentication → URL Configuration** se debe configurar:

- **Site URL:** la URL pública de la aplicación.
- **Redirect URLs:** la URL pública seguida de `/**` y las URLs locales autorizadas durante desarrollo.

Ejemplo local:

```text
http://localhost:3000/**
http://127.0.0.1:3000/**
```

La URL pública debe coincidir con `NEXT_PUBLIC_SITE_URL`.

## Plantillas de correo

Las plantillas versionadas para desarrollo local están en:

```text
supabase/templates/confirmation.html
supabase/templates/recovery.html
```

En un proyecto alojado, su contenido debe copiarse en **Authentication → Email Templates**. Ambos enlaces usan `token_hash`, de modo que la aplicación pueda verificar el OTP y persistir la sesión SSR.

## Proveedor de correo

Los correos de confirmación y recuperación pertenecen a Supabase Auth y deben configurarse con el SMTP seguro del proyecto. Esto es independiente del webhook de n8n usado por la cola de notificaciones transaccionales de actividades y certificados.

## Regla de identidad

El registro envía datos validados como metadatos de Auth. El trigger `handle_campus_user_registration` procesa únicamente altas con `registration_source = campus` y, dentro de la misma transacción:

1. normaliza y valida el documento;
2. bloquea concurrentemente esa identidad;
3. reutiliza la persona existente o crea una nueva;
4. crea una sola `user_account` activa con rol `student`.

Si cualquier paso falla, también se revierte la creación de `auth.users`.

## Separación del acceso interno

- La navegación pública no publica enlaces al módulo administrativo.
- `/admin/login` es un portal independiente, sin opción de registro y con metadata `noindex`.
- Las rutas `/admin/*` redirigen al acceso interno cuando no existe sesión.
- El formulario administrativo rechaza cuentas `student` con un mensaje genérico.
- Conocer la URL no concede acceso: Proxy realiza una comprobación temprana y cada layout, Server Action, Route Handler, RPC y política RLS vuelve a validar el rol.
- Las cuentas `operator` y `administrator` se aprovisionan de forma interna; el registro público continúa creando exclusivamente `student`.

## Gestión de usuarios internos (Hito 17)

Con el frontend y las migraciones del Hito 17 activos, un administrador completo puede abrir **Usuarios → cuenta → Restablecer contraseña** y confirmar la clave nueva. Esto actualiza la cuenta de Supabase Auth mediante la API administrativa en el servidor. La auditoría registra quién solicitó el cambio, la cuenta afectada y el resultado, sin almacenar la clave. Para restablecer la contraseña propia se sigue el mismo recorrido, abriendo la propia ficha.

El alta prefiere la misma identidad institucional por tipo y número de documento. Si hay una cuenta interna desactivada, se abre su ficha para revisar el rol, restablecer la contraseña y reactivar el acceso. La recuperación pública por correo conserva su configuración independiente. El módulo no requiere SMTP para el restablecimiento administrativo.

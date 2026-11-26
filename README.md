# Clinical-Diagnoses

## Historias Clínicas Seguras

Proyecto académico de la materia **Sistemas en la Nube**. Presenta una aplicación web para registrar, consultar y administrar historias clínicas con imágenes, empaquetada en contenedores Docker y desplegable en Kubernetes.

El sistema está dividido en un frontend estático servido por Nginx y una API desarrollada con Flask. En Kubernetes, Nginx recibe las solicitudes del navegador y reenvía las llamadas `/api/` al servicio interno del backend. Los archivos de las historias se guardan en un volumen persistente.

> **Alcance académico:** la aplicación sirve para demostraciones y aprendizaje. No debe utilizarse para almacenar información médica real ni para operar como sistema clínico de producción. Consulte [Seguridad y limitaciones](#seguridad-y-limitaciones).

## Objetivos del proyecto

- Crear imágenes Docker independientes para el frontend y el backend.
- Desplegar ambos componentes en Kubernetes y conectarlos mediante Services.
- Mantener los archivos del backend en almacenamiento persistente.
- Aplicar comprobaciones de salud y límites de recursos a los contenedores.
- Incluir manifiestos opcionales para observar métricas del clúster con Prometheus y Grafana.

## Funcionalidades

- **Registro de historias:** nombre del paciente, profesional responsable, fecha, diagnóstico, cédula ecuatoriana e imagen.
- **Validación de datos:** el backend valida el formato de fecha y el dígito verificador de la cédula ecuatoriana.
- **Protección demostrativa de archivos:** el backend transforma los metadatos y cifra la imagen antes de guardarlos.
- **Consulta:** permite buscar por cédula, paciente o doctor.
- **Visualización:** muestra las historias como tarjetas y permite abrir el detalle con su imagen.
- **Privacidad visual:** la interfaz oculta parte de la cédula y muestra sus últimos cuatro dígitos.
- **Inicio de sesión:** cuatro cuentas iniciales para tres doctores y un administrador. La cuenta del doctor queda vinculada al nombre registrado en las historias que crea.
- **Administración de usuarios:** el administrador puede crear cuentas, cambiar nombres y perfiles, activar o desactivar accesos, establecer contraseñas y eliminar cuentas. El panel también muestra las solicitudes de cambio enviadas por los doctores.
- **Contraseña del doctor:** durante el primer acceso, el doctor reemplaza su contraseña temporal. En los accesos posteriores no puede cambiarla directamente; envía una solicitud con motivo opcional para que el administrador establezca la nueva clave.
- **Solicitudes de contraseña:** el doctor puede consultar el estado de la solicitud. El administrador la aprueba estableciendo la nueva contraseña o la rechaza. Después de una aprobación, el doctor puede crear otra solicitud con un motivo nuevo.
- **Cambio de contraseña del administrador:** el administrador puede actualizar su propia clave desde su cuenta.
- **Eliminación:** desde la interfaz se realiza una eliminación lógica, que mueve los archivos a una carpeta de papelera.
- **Estado de salud:** frontend y backend exponen `/healthz` para las sondas de Kubernetes.

## Arquitectura

El diagrama muestra el camino de construcción de las imágenes, el acceso a la interfaz, el enrutamiento interno de la API, la persistencia y el monitoreo opcional. El borde discontinuo delimita el clúster kind; las flechas cian representan tráfico y operaciones de la aplicación.

![Diagrama detallado de la arquitectura de Clinical-Diagnoses](docs/arquitectura-clinical-diagnoses.svg)

| Componente              | Tecnología                   | Responsabilidad                                                                                                                            |
| ----------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend                | HTML, CSS, JavaScript y Nginx | Sirve una página HTML independiente por ruta, incluye control de sesión y redirige `/api/` al backend. |
| Backend                 | Python y Flask                | API HTTP, autenticación por sesión, roles, administración de usuarios, validación, búsqueda e historias.                              |
| Contenedores            | Docker                        | Imágenes `clinical-diagnoses-frontend:2.8` y `clinical-diagnoses-backend:2.3`.                                                        |
| Orquestación           | Kubernetes / kind             | Deployments, Services, sondas, recursos y namespace `clinical-diagnoses`.                                                                |
| Persistencia            | PVC de Kubernetes             | Monta el directorio `/app/storage` del backend.                                                                                          |
| Observabilidad opcional | Prometheus y Grafana          | Manifiestos para métricas de Kubernetes y panel del pod backend.                                                                          |

La aplicación **no utiliza MySQL, MongoDB ni otra base de datos**. Los registros se guardan como archivos en `storage/`: un archivo JSON para los metadatos y un archivo `.enc` para la imagen cifrada. Las cuentas se guardan en `storage/.auth/users.json`, con hashes PBKDF2 de las contraseñas; no se guardan claves en texto plano. Las solicitudes de cambio de contraseña se conservan en `storage/.auth/password_requests.json`. La clave de firma de sesión se genera localmente en `storage/.auth/session.key`. El PVC de Kubernetes se monta en `/app/storage` para conservar los registros, las cuentas y la clave entre recreaciones del pod. La eliminación lógica mueve los archivos a `trash/`, directorio que no está dentro del PVC actual.

Las cuentas iniciales son `omsuburg` (Oscar Muñoz), `nfazu` (Nicole Azú), `jvvera` (José Vera) y `admin` (Administrador). Las credenciales iniciales se entregan fuera del repositorio. En su primer inicio de sesión, el doctor cambia la contraseña temporal desde **Cambiar contraseña**. En los siguientes accesos, esa página solo muestra el formulario de solicitud: el administrador establece la nueva clave al aprobarla y se invalidan las sesiones previas del doctor. Cuando la solicitud ya fue aprobada o rechazada, el formulario queda disponible para enviar otra solicitud con un motivo nuevo. El administrador puede cambiar su propia clave desde la misma opción y gestionar solicitudes y cuentas en **Administrar usuarios**.

El inicio de sesión usa una cookie firmada por Flask, `HttpOnly` y `SameSite=Strict`, con sesiones de ocho horas. Para servir la aplicación mediante HTTPS, configure `CLINICAL_DIAGNOSES_COOKIE_SECURE=1` en el backend.

## Rutas de la interfaz

Cada ruta entrega un documento HTML propio; no se muestran varias vistas apiladas en una misma página. Nginx redirige `/` a `/login` y conserva la URL solicitada en la barra del navegador.

| Ruta | Página | Acceso |
| --- | --- | --- |
| `/login` | Inicio de sesión | Pública; una sesión activa redirige a la pantalla correspondiente. |
| `/change-password` | Cambio o solicitud de contraseña | Requiere sesión. El doctor cambia la clave temporal en el primer acceso; después solicita el cambio al administrador. El administrador puede cambiar su propia clave. |
| `/app` | Registro y consulta de historias | Requiere sesión activa y una cuenta habilitada para continuar. |
| `/admin/users` | Administración de usuarios | Requiere una sesión con rol de administrador. |

Tras iniciar sesión, cualquier cuenta con contraseña inicial pendiente va a `/change-password`. Para los doctores, esa ruta muestra únicamente el formulario de cambio de contraseña temporal mientras `must_change_password` esté activo; después muestra únicamente el formulario de solicitud. El resto de las cuentas habilitadas llega a `/app`. Los enlaces y el cierre de sesión navegan a la ruta correspondiente.

## API del backend

El frontend consume la API a través de Nginx. El prefijo de las rutas es `/api`.

| Método               | Ruta                                             | Descripción                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`              | `/api/auth/login`                              | Valida usuario y contraseña e inicia una sesión.                                                                                                                                                               |
| `GET`               | `/api/auth/me`                                 | Devuelve el usuario asociado a la sesión actual.                                                                                                                                                                |
| `POST`              | `/api/auth/logout`                             | Cierra la sesión.                                                                                                                                                                                               |
| `POST`              | `/api/auth/password`                           | Cambia la contraseña del administrador o la temporal de un doctor en su primer acceso. Los demás cambios de doctor requieren aprobación administrativa.                                                                                                   |
| `GET`, `POST`        | `/api/auth/password-request`                   | Consulta o crea una solicitud de cambio de contraseña; requiere sesión de doctor.                                                                                                                               |
| `GET`                | `/api/admin/password-requests`                 | Lista solicitudes de cambio; requiere rol admin.                                                                                                                                                                |
| `POST`               | `/api/admin/password-requests/{id}/approve`    | Aprueba una solicitud y establece la nueva contraseña del doctor; requiere rol admin.                                                                                                                         |
| `POST`               | `/api/admin/password-requests/{id}/reject`     | Rechaza una solicitud; requiere rol admin.                                                                                                                                                                     |
| `GET`, `POST`     | `/api/admin/users`                             | Lista usuarios o crea uno; requiere rol admin.                                                                                                                                                                   |
| `PATCH`, `DELETE` | `/api/admin/users/{usuario}`                   | Modifica nombre, perfil o estado, o elimina una cuenta; requiere rol admin.                                                                                                                                      |
| `POST`              | `/api/admin/users/{usuario}/password`          | Establece una nueva contraseña para una cuenta; requiere rol admin. Las solicitudes pendientes del usuario quedan aprobadas. |
| `POST`              | `/api/upload_record`                           | Crea una historia. Recibe `multipart/form-data` con `paciente`, `doctor`, `fecha`, `diagnostico`, `cedula` e `imagen`. Requiere sesión. En cuentas doctor, el backend usa el nombre de la cuenta. |
| `GET`               | `/api/records`                                 | Devuelve los identificadores de las historias guardadas; requiere sesión.                                                                                                                                       |
| `GET`               | `/api/decrypt_record/{id}`                     | Devuelve metadatos e imagen de una historia; requiere sesión.                                                                                                                                                   |
| `GET`               | `/api/search?type={campo}&q={texto}&limit={n}` | Busca por `cedula`, `paciente` o `doctor`; requiere sesión. El backend limita el resultado a un máximo de 500 registros.                                                                                 |
| `DELETE`            | `/api/record/{id}`                             | Mueve la historia a la papelera; requiere sesión.                                                                                                                                                               |
| `DELETE`            | `/api/record/{id}?hard=1`                      | Elimina permanentemente los archivos de esa historia; requiere rol admin.                                                                                                                                        |
| `GET`               | `/healthz`                                     | Endpoint de salud del backend.                                                                                                                                                                                   |

## Estructura del repositorio

```text
.
├── backend/
│   ├── app.py                     # API Flask, sesión, usuarios y lógica de historias
│   ├── requirements.txt           # Dependencias Python
│   └── Dockerfile                  # Imagen del backend
├── frontend/
│   ├── login.html                 # Inicio de sesión
│   ├── change-password.html       # Cambio de contraseña
│   ├── app.html                   # Registro, búsqueda y consulta
│   ├── admin-users.html           # Administración de usuarios
│   ├── auth.js                    # Sesión y control de acceso a rutas
│   ├── login.js                   # Lógica del inicio de sesión
│   ├── change-password.js         # Lógica del cambio de contraseña
│   ├── app.js                     # Flujo de historias clínicas
│   ├── admin.js                   # Gestión de cuentas y solicitudes de contraseña
│   ├── styles.css                # Estilos
│   ├── nginx.conf                 # Servidor estático y proxy de /api/
│   └── Dockerfile                 # Imagen del frontend
├── docs/
│   └── arquitectura-clinical-diagnoses.svg # Diagrama visual de arquitectura
└── k8s/
    ├── namespace.yaml             # Namespace clinical-diagnoses
    ├── pvc.yaml                   # Volumen persistente
    ├── backend-*.yaml              # Deployment y Service del backend
    ├── frontend-*.yaml             # Deployment y Service del frontend
    └── monitor/                    # Recursos opcionales de monitoreo
```

## Requisitos

- Docker Engine.
- `kubectl` configurado para el clúster que se utilizará.
- kind, si se ejecuta Kubernetes localmente dentro de Docker.
- Un StorageClass disponible en el clúster para aprovisionar el PVC.

## Construir las imágenes

Desde la raíz del repositorio:

```bash
docker build -t clinical-diagnoses-backend:2.3 ./backend
docker build -t clinical-diagnoses-frontend:2.8 ./frontend
```

Para consultar las imágenes locales:

```bash
docker image ls | grep clinical-diagnoses
```

### Usar los contenedores con Docker

El proxy del frontend busca el backend con el nombre `clinical-diagnoses-backend-service`. Para una ejecución de demostración fuera de Kubernetes, se puede proporcionar ese nombre como alias de red:

```bash
docker network create clinical-diagnoses-network
docker volume create clinical-diagnoses-storage

docker run -d \
  --name clinical-diagnoses-backend \
  --network clinical-diagnoses-network \
  --network-alias clinical-diagnoses-backend-service \
  --mount source=clinical-diagnoses-storage,target=/app/storage \
  clinical-diagnoses-backend:2.3

docker run -d \
  --name clinical-diagnoses-frontend \
  --network clinical-diagnoses-network \
  -p 8080:80 \
  clinical-diagnoses-frontend:2.8
```

Abra [http://localhost:8080](http://localhost:8080). El volumen `clinical-diagnoses-storage` mantiene los archivos del backend entre recreaciones del contenedor. Esta modalidad es útil para una demostración sencilla; el despliegue principal descrito a continuación utiliza Kubernetes.

## Desplegar en Kubernetes con kind

Los manifiestos utilizan el namespace `clinical-diagnoses`, la imagen `clinical-diagnoses-backend:2.3` y la imagen `clinical-diagnoses-frontend:2.8`. Si el clúster kind local se llama `local-dev`, cárguele las imágenes construidas:

```bash
kind load docker-image clinical-diagnoses-backend:2.3 clinical-diagnoses-frontend:2.8 --name local-dev
```

Si el clúster tiene otro nombre, reemplace `local-dev` por el nombre que muestra `kind get clusters`.

Aplique los manifiestos de la aplicación en este orden:

```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/pvc.yaml
kubectl apply -f k8s/backend-service.yaml
kubectl apply -f k8s/frontend-service.yaml
kubectl apply -f k8s/backend-deployment.yaml
kubectl apply -f k8s/frontend-deployment.yaml
```

Compruebe el estado de los componentes:

```bash
kubectl get pods,services,pvc -n clinical-diagnoses
kubectl rollout status deployment/clinical-diagnoses-backend -n clinical-diagnoses
kubectl rollout status deployment/clinical-diagnoses-frontend -n clinical-diagnoses
```

Para acceder a la interfaz de forma local, abra un túnel con `kubectl port-forward`:

```bash
kubectl port-forward -n clinical-diagnoses service/clinical-diagnoses-frontend-service 8080:80
```

Con el túnel activo, visite [http://localhost:8080](http://localhost:8080). El Service del frontend es de tipo `LoadBalancer`; en kind normalmente no recibe una IP externa, por lo que el reenvío de puertos es una forma directa de acceder a la aplicación.

### Verificar archivos persistidos y datos cifrados dentro del pod

Las historias se guardan en `/app/storage` dentro del pod del backend. El PVC `clinical-diagnoses-storage` monta esa ruta. Para localizar el pod:

```bash
kubectl get pods -n clinical-diagnoses -l app=clinical-diagnoses-backend
```

Abre una consola dentro del contenedor:

```bash
kubectl exec -it -n clinical-diagnoses deployment/clinical-diagnoses-backend -- sh
```

En el prompt del contenedor, lista el volumen, los archivos de las historias y el directorio de autenticación:

```sh
pwd
ls -lah /app/storage
ls -lah /app/storage/.auth
```

Cada historia normalmente ocupa dos archivos con el mismo identificador: `<id>.json` contiene los metadatos codificados, la clave compartida de la demostración y el hash de la imagen; `<id>.enc` contiene la imagen cifrada, codificada en Base64. Para comprobar que cada par existe, revisar los campos del JSON y validar el Base64 de las imágenes sin imprimir datos clínicos, ejecuta dentro del contenedor:

```sh
python - <<'PY'
import base64
import json
from pathlib import Path

storage = Path('/app/storage')
json_ids = {path.stem for path in storage.glob('*.json')}
image_ids = {path.stem for path in storage.glob('*.enc')}

if not json_ids and not image_ids:
    print('No hay archivos de historias en /app/storage.')

for record_id in sorted(json_ids | image_ids):
    metadata_path = storage / f'{record_id}.json'
    image_path = storage / f'{record_id}.enc'
    print(f'{record_id}: JSON {"OK" if record_id in json_ids else "FALTA"} | ENC {"OK" if record_id in image_ids else "FALTA"}')

    if metadata_path.exists():
        metadata = json.loads(metadata_path.read_text(encoding='utf-8'))
        print('  Campos JSON:', ', '.join(sorted(metadata.keys())))

    if image_path.exists():
        try:
            encrypted_bytes = base64.b64decode(image_path.read_text(encoding='utf-8'), validate=True)
            print(f'  Base64 válido; {len(encrypted_bytes)} bytes de IV y contenido cifrado.')
        except Exception as error:
            print(f'  Base64 inválido: {error}')
PY
```

Sal del contenedor con `exit`. Para revisar una historia descifrada, usa la interfaz con una sesión autorizada; no imprimas en la terminal el JSON completo, `.auth/users.json` ni `.auth/session.key`. El primero contiene hashes de contraseñas y el segundo es la clave de firma de sesión. Esta revisión solo confirma que los archivos y su codificación existen; no demuestra que el cifrado sea seguro. En esta implementación académica, `shared_key` está guardada junto a los metadatos y el esquema no ofrece protección adecuada para información clínica real.

La eliminación lógica mueve los archivos a `/app/trash`, que no está montado en el PVC. Puedes listar esa carpeta mientras el pod siga activo con `ls -lah /app/trash`; sus contenidos pueden perderse al eliminar el pod.

### Actualizar las imágenes durante el desarrollo

Después de modificar el código, reconstruya las imágenes, vuelva a cargarlas en kind y reinicie los Deployments para que los pods usen la nueva versión:

```bash
docker build -t clinical-diagnoses-backend:2.3 ./backend
docker build -t clinical-diagnoses-frontend:2.8 ./frontend
kind load docker-image clinical-diagnoses-backend:2.3 clinical-diagnoses-frontend:2.8 --name local-dev
kubectl rollout restart deployment/clinical-diagnoses-backend -n clinical-diagnoses
kubectl rollout restart deployment/clinical-diagnoses-frontend -n clinical-diagnoses
```

### Persistencia y eliminación del despliegue

El manifiesto `k8s/pvc.yaml` solicita un PVC de 1 GiB. Kubernetes lo enlaza a un volumen proporcionado por el StorageClass predeterminado del clúster. Si el PVC se elimina, el resultado final depende de la política de recuperación del PersistentVolume: puede conservar o eliminar los datos. Revise esa política antes de eliminar recursos con información que desee mantener.

Para retirar solo los Deployments y Services:

```bash
kubectl delete -f k8s/backend-deployment.yaml
kubectl delete -f k8s/frontend-deployment.yaml
kubectl delete -f k8s/backend-service.yaml
kubectl delete -f k8s/frontend-service.yaml
```

No elimine el PVC ni el namespace si necesita conservar los archivos de historias.

## Monitoreo opcional

La carpeta `k8s/monitor/` contiene manifiestos separados para Prometheus, kube-state-metrics y Grafana. Instale primero el namespace de monitoreo y luego los recursos de cada componente:

```bash
kubectl apply -f k8s/monitor/monitoring-namespace.yaml
kubectl apply -f k8s/monitor/metrics/
kubectl apply -f k8s/monitor/prometheus/
kubectl apply -f k8s/monitor/grafana/
```

El dashboard de Grafana consulta métricas de CPU, memoria y reinicios de pods en el namespace `clinical-diagnoses`, con un selector para el pod del backend. Para abrir Grafana localmente:

```bash
kubectl port-forward -n monitoring service/grafana 3000:3000
```

Visite [http://localhost:3000](http://localhost:3000). El manifiesto habilita acceso anónimo con rol de solo lectura, configuración adecuada únicamente para una demostración local.

## Seguridad y limitaciones

Este proyecto ilustra conceptos, no implementa un sistema seguro para datos clínicos reales:

- La autenticación y los roles son una implementación académica. Las sesiones usan cookies firmadas y los endpoints de historias requieren inicio de sesión; la eliminación permanente y la administración de usuarios requieren rol admin.
- El frontend enmascara parcialmente la cédula, pero la API de detalle y búsqueda devuelve el dato completo a cualquier usuario autenticado. No hay permisos de lectura separados por doctor ni auditoría de accesos.
- Las cuentas se almacenan en un archivo JSON local, no en una base de datos ni en un servicio de identidad. El archivo y la clave de sesión deben conservarse en almacenamiento protegido y persistente.
- La clave usada para proteger los metadatos y la imagen se guarda junto con los datos en el mismo archivo JSON. Por ello, la protección criptográfica es demostrativa y no ofrece confidencialidad efectiva frente a quien pueda leer los archivos.
- El esquema de generación de bits inspirado en BB84 es una simulación educativa. No implementa un protocolo cuántico ni un intercambio seguro de claves.
- El modo CBC utilizado para la imagen no proporciona autenticación criptográfica del contenido.
- Los doctores cambian su contraseña temporal en el primer acceso. Después, un administrador revisa cada solicitud, establece la nueva clave y la comunica por un canal independiente. El sistema no incluye segundo factor ni recuperación automática.
- No hay copias de seguridad ni política de retención implementadas en el código.

Por estas razones, use datos ficticios en presentaciones y pruebas académicas.

## Licencia y uso

Repositorio de trabajo académico para la materia **Sistemas en la Nube**.

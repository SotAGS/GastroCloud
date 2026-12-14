# Arquitectura actual de GastroCloud

Estos diagramas actualizan las secciones de casos de uso, dominio, secuencia, clases y persistencia del documento técnico. Reflejan el código de la aplicación en su estado actual; cuando el documento describe una idea que todavía no está implementada, se aclara al final.

## 1. Despliegue y componentes

```mermaid
flowchart LR
  Browser[Empleado, gerente o administrador<br/>Navegador web]

  subgraph Render[Render]
    Web[Servicio web<br/>Node.js + TypeScript + Express]
    Views[Vistas EJS<br/>HTML, CSS y JavaScript]
    MW[Middlewares<br/>sesión, autenticación, permisos,<br/>tenant, validación y soporte]
    Routes[Rutas Express]
    Controllers[Controladores]
    Services[Servicios de negocio<br/>ventas, compras, stock, catálogo,<br/>seguridad, reportes y backups]
    State[Patrón State<br/>ciclo de compra]
    ORM[Repositorios y Sequelize ORM]
    Web --> Views
    Web --> MW --> Routes --> Controllers --> Services
    Services --> State
    Services --> ORM
    Controllers --> Views
  end

  subgraph Data[Persistencia PostgreSQL]
    DB[(PostgreSQL<br/>empresas, usuarios, roles,<br/>operaciones, auditoría,<br/>backups y sesiones)]
  end

  AI[OpenAI API<br/>opcional, si hay clave configurada]
  Browser <-->|HTTPS| Web
  ORM <-->|SQL| DB
  MW -->|sesiones| DB
  Services -. contexto acotado de la empresa .-> AI

  Tenant[Separación por empresa<br/>companyId en las operaciones]
  LocalScope[Stock y operaciones<br/>asociados a sucursal]
  Services -. aplica .-> Tenant
  Services -. aplica .-> LocalScope
```

La autenticación mantiene la sesión en PostgreSQL. Las pantallas se renderizan en el servidor con EJS. Las solicitudes pasan por controles de sesión, permisos y alcance de empresa antes de ejecutar las operaciones. El stock se consulta y actualiza para la sucursal de la operación.

## 2. Casos de uso y controles de acceso

```mermaid
flowchart LR
  User[Usuario autenticado]
  Role[Rol de la empresa]
  Permission[Permisos del rol]
  Admin[ADMIN<br/>acceso total dentro de su empresa]
  Modules[Funciones del sistema]
  Sale[Ventas]
  Purchase[Compras y recepción parcial]
  Stock[Stock por sucursal]
  Catalog[Productos, recetas,<br/>categorías y proveedores]
  Report[Reportes y auditoría]
  Security[Usuarios y roles]
  Backup[Backups y recuperación<br/>de datos operativos]
  Plan[Plan de la empresa]
  AI[Asistente IA<br/>requiere Premium]
  Company[(Empresa activa)]

  User --> Role
  Role --> Permission
  Permission --> Modules
  Modules --> Sale
  Modules --> Purchase
  Modules --> Stock
  Modules --> Catalog
  Modules --> Report
  Modules --> Security
  Modules --> Backup
  Modules --> Plan
  Modules --> AI
  Admin -. omite el chequeo modular .-> Modules
  Admin --> Plan
  Admin --> Backup
  Company -->|plan y vencimiento| AI
  User -->|companyId| Company
  User -->|localId cuando corresponde| Stock
```

El `ADMIN` tiene acceso completo a los módulos dentro de su empresa. Algunas acciones sensibles agregan una regla de rol específica: por ejemplo, actualizar el plan es una acción de administrador; crear/recibir/cerrar compras requiere `ADMIN`; backups están habilitados para `ADMIN` y `GERENTE`. Para los demás roles, los permisos granulares se almacenan por rol y empresa. La cuenta de soporte tiene un contexto separado y no puede modificar los datos al consultar otra empresa.

## 3. Dominio y relaciones persistentes

```mermaid
erDiagram
  COMPANY {
    uuid id PK
    string name
    string subscriptionPlan
    string subscriptionStatus
    datetime premiumExpiresAt
    boolean isActive
  }
  LOCAL {
    uuid id PK
    uuid companyId FK
    string name
    boolean isActive
  }
  ROLE {
    uuid id PK
    uuid companyId FK
    string name
    boolean companyWideAccess
  }
  ROLE_PERMISSION {
    uuid id PK
    uuid roleId FK
    string module
    string action
  }
  USER {
    uuid id PK
    uuid companyId FK
    uuid localId FK
    uuid roleId FK
    string username
    string passwordHash
    boolean isActive
    datetime deletedAt
  }
  CATEGORY {
    uuid id PK
    uuid companyId FK
    uuid localId FK
    string name
    boolean isActive
  }
  PRODUCT {
    uuid id PK
    uuid companyId FK
    uuid localId FK
    uuid categoryId FK
    uuid supplierId FK
    string sku
    string name
    string productType
    string unit
    decimal salePrice
    boolean isActive
  }
  SUPPLIER {
    uuid id PK
    uuid companyId FK
    string businessName
    boolean isActive
  }
  STOCK {
    uuid id PK
    uuid localId FK
    uuid productId FK
    decimal currentQuantity
    decimal minimumQuantity
  }
  PRODUCT_RECIPE_ITEM {
    uuid id PK
    uuid companyId FK
    uuid productId FK
    uuid ingredientProductId FK
    decimal quantity
  }
  PURCHASE {
    uuid id PK
    uuid companyId FK
    uuid localId FK
    uuid supplierId FK
    uuid createdByUserId FK
    string status
    decimal total
  }
  PURCHASE_DETAIL {
    uuid id PK
    uuid purchaseId FK
    uuid productId FK
    decimal quantity
    decimal receivedQuantity
    decimal unitCost
  }
  SALE {
    uuid id PK
    uuid companyId FK
    uuid localId FK
    uuid createdByUserId FK
    string status
    decimal total
  }
  SALE_DETAIL {
    uuid id PK
    uuid saleId FK
    uuid productId FK
    decimal quantity
    decimal unitPrice
  }
  SALE_STOCK_CONSUMPTION {
    uuid id PK
    uuid saleId FK
    uuid productId FK
    decimal quantity
  }
  INVENTORY_MOVEMENT {
    uuid id PK
    uuid productId FK
    uuid stockId FK
    uuid createdByUserId FK
    string movementType
    string originType
    decimal quantity
  }
  AUDIT_EVENT {
    uuid id PK
    uuid companyId
    uuid userId
    uuid localId
    string eventType
    datetime createdAt
  }
  COMPANY_BACKUP {
    uuid id PK
    uuid companyId
    uuid createdByUserId
    string kind
    jsonb data
  }
  SUPPORT_ACCOUNT {
    uuid userId PK
    boolean canManageSupport
  }
  SUPPORT_ACTIVITY {
    uuid companyId
    uuid userId
    string actorType
    string method
    string path
    string action
  }

  COMPANY ||--o{ LOCAL : contiene
  COMPANY o|--o{ USER : registra
  COMPANY o|--o{ ROLE : define
  COMPANY ||--o{ CATEGORY : organiza
  COMPANY ||--o{ PRODUCT : posee
  COMPANY ||--o{ SUPPLIER : administra
  COMPANY ||--o{ PURCHASE : registra
  COMPANY ||--o{ SALE : registra
  COMPANY ||--o{ AUDIT_EVENT : audita
  COMPANY ||--o{ COMPANY_BACKUP : respalda
  USER ||--o| SUPPORT_ACCOUNT : habilita
  COMPANY ||--o{ SUPPORT_ACTIVITY : registra
  ROLE ||--o{ ROLE_PERMISSION : habilita
  ROLE ||--o{ USER : asigna
  LOCAL ||--o{ USER : asigna
  LOCAL ||--o{ CATEGORY : organiza
  LOCAL ||--o{ PRODUCT : administra
  LOCAL ||--o{ STOCK : mantiene
  LOCAL ||--o{ PURCHASE : recibe
  LOCAL ||--o{ SALE : opera
  CATEGORY ||--o{ PRODUCT : clasifica
  PRODUCT ||--o{ STOCK : inventaria
  PRODUCT ||--o{ PRODUCT_RECIPE_ITEM : producto_elaborado
  PRODUCT ||--o{ PRODUCT_RECIPE_ITEM : ingrediente
  SUPPLIER ||--o{ PURCHASE : provee
  SUPPLIER ||--o{ PRODUCT : suministra
  USER ||--o{ PURCHASE : crea
  USER ||--o{ SALE : registra
  USER ||--o{ INVENTORY_MOVEMENT : ejecuta
  USER ||--o{ SUPPORT_ACTIVITY : genera
  PURCHASE ||--|{ PURCHASE_DETAIL : incluye
  PRODUCT ||--o{ PURCHASE_DETAIL : comprado
  SALE ||--|{ SALE_DETAIL : incluye
  PRODUCT ||--o{ SALE_DETAIL : vendido
  SALE ||--o{ SALE_STOCK_CONSUMPTION : descuenta
  PRODUCT ||--o{ SALE_STOCK_CONSUMPTION : consumido
  STOCK ||--o{ INVENTORY_MOVEMENT : historial
  PRODUCT ||--o{ INVENTORY_MOVEMENT : movimiento
```

`companyId` delimita los datos de cada empresa. Aunque el modelo permite asociar varias sucursales a una empresa, la regla de uso acordada es registrar cada sucursal autónoma como empresa separada. La tabla `stock` conserva la cantidad por combinación de producto y sucursal. El usuario, la empresa, la sucursal y el rol tienen estados o baja lógica; productos, categorías y proveedores pueden darse de baja y recuperarse sin borrar su historial.

## 4. Secuencia de venta con receta

```mermaid
sequenceDiagram
  actor Empleado
  participant Web as Express / permisos
  participant Sale as SaleService
  participant Recipe as Receta del producto
  participant Stock as StockRepository
  participant DB as PostgreSQL

  Empleado->>Web: Confirma venta de productos
  Web->>Web: Autentica y valida permiso ventas:create
  Web->>Sale: Crea venta dentro de companyId y localId
  Sale->>DB: Inicia transacción
  Sale->>DB: Busca productos activos de la empresa
  Sale->>Recipe: Consulta ingredientes y cantidades por unidad
  Recipe-->>Sale: Lista de ingredientes (o producto sin receta)
  loop Cada producto o ingrediente a descontar
    Sale->>Stock: Lee stock de la sucursal y bloquea/valida cantidad
    Stock-->>Sale: Stock disponible
  end
  alt Hay stock suficiente
    Sale->>DB: Guarda venta y detalles
    Sale->>DB: Descuenta stock de producto o ingredientes
    Sale->>DB: Registra movimientos y consumo asociado a la venta
    Sale->>DB: Confirma transacción
    DB-->>Empleado: Venta registrada
  else Falta stock
    Sale->>DB: Revierte transacción
    DB-->>Empleado: Muestra error de stock insuficiente
  end
```

Un producto con receta descuenta sus materias primas; un producto sin receta descuenta su propio stock. La venta, sus detalles, los consumos y los movimientos se guardan de manera transaccional. Al anular una venta se registra la devolución correspondiente al stock.

## 5. Estados de compra (patrón State)

```mermaid
stateDiagram-v2
  state "Completa (también RECIBIDA)" as Completa
  [*] --> Pendiente
  Pendiente --> ParcialmenteRecibida: recepción incompleta
  Pendiente --> Completa: recepción total
  Pendiente --> Cancelada: cancelar
  ParcialmenteRecibida --> ParcialmenteRecibida: nueva recepción incompleta
  ParcialmenteRecibida --> Completa: recibir faltante
  ParcialmenteRecibida --> CerradaConFaltante: cerrar con faltante
  Completa --> Cerrada: cerrar compra
  Cancelada --> [*]
  CerradaConFaltante --> [*]
  Cerrada --> [*]
```

Cada transición se valida con una clase de estado. Recibir una compra aumenta el stock por la cantidad efectivamente recibida, lo que permite registrar entregas parciales y luego completarlas o cerrarlas dejando faltante.

`RECIBIDA` se conserva como estado histórico compatible; la fábrica lo interpreta con el mismo comportamiento que `COMPLETA`.

## 6. Secuencia de compra y recepción

```mermaid
sequenceDiagram
  actor Administrador
  participant Web as Express / permisos
  participant Purchase as PurchaseService
  participant State as PurchaseState
  participant Stock as StockService
  participant DB as PostgreSQL

  Administrador->>Web: Agrega productos de varios proveedores al carrito
  Web->>Web: Autentica, valida compras:create y rol ADMIN
  Web->>Purchase: Envía carrito para empresa y sucursal
  Purchase->>Purchase: Comprueba proveedor activo asignado a cada producto
  Purchase->>Purchase: Agrupa los detalles por proveedor
  loop Cada proveedor del carrito
    Purchase->>DB: Guarda un pedido PENDIENTE y sus detalles
  end
  DB-->>Administrador: Muestra los pedidos independientes creados

  Administrador->>Web: Indica cantidades recibidas
  Web->>Web: Valida compras:update-status y rol ADMIN
  Web->>Purchase: Recibe cantidades por detalle
  Purchase->>State: Valida transición desde el estado actual
  Purchase->>DB: Actualiza receivedQuantity
  Purchase->>Stock: Suma solo las unidades que llegaron
  Stock->>DB: Actualiza stock y agrega movimientos de entrada
  Purchase->>State: Determina recepción completa o parcial
  State-->>Purchase: COMPLETA o PARCIALMENTE_COMPLETA
  Purchase->>DB: Guarda nuevo estado en la transacción
  DB-->>Administrador: Muestra recepción y faltantes
```

## Cambios frente al diseño anterior

- El dominio ahora diferencia `PRODUCT` y `RAW_MATERIAL`; las recetas registran qué materias primas consume cada producto vendido.
- Cada producto mantiene un proveedor obligatorio; el carrito agrupa sus renglones y genera una compra independiente por proveedor.
- Las compras permiten recepción parcial y cierre con faltante, con estados terminales explícitos.
- Stock y movimientos se vinculan a la sucursal de la operación; las consultas y escrituras respetan el alcance de empresa.
- Los roles tienen permisos granulares y los registros con baja lógica se conservan para consulta y recuperación.
- Los backups contienen datos operativos de una sola empresa y la restauración valida el `companyId`.
- Peso y volumen se guardan en kg y L; la interfaz los muestra en gramos o ml cuando corresponde.

## Diferencias entre el documento y el código actual

El documento técnico incluye un flujo de carrito y varios diagramas previos al desarrollo. La aplicación actual registra ventas directamente, controla stock y mantiene detalle de venta; no hay un módulo de carrito independiente. El asistente responde con contexto acotado de la empresa y puede consultar OpenAI solo si la clave de API está configurada; sin ella, usa respuestas locales. La activación Premium disponible en la demo no equivale a una pasarela de pagos productiva. Estos puntos deben mostrarse como alcance actual, no como funcionalidades completas descritas en el documento de propuesta.

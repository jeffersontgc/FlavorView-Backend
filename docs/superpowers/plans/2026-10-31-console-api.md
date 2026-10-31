# Console API (web-be) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the root-only read operations the FlavorView console needs, make `removeRestaurant` also remove its owner, and fix the `isActive` default bug in the update inputs.

**Architecture:** NestJS + GraphQL code-first + TypeORM, feature folders. Listings live in the service of their own module and are exposed by that module's resolver; the two queries that combine several modules (`restaurantSummary`, `dashboardStats`) live in a new `src/console/` module that only composes services (same pattern as `src/menu/`). Multi-step writes use `runInTransaction` (`src/database/utils/run-in-transaction.ts`).

**Tech Stack:** NestJS 12, @nestjs/graphql 14 (Apollo 5, graphql 16), TypeORM 1.x, Postgres 18, Vitest 4, class-validator.

**Spec:** `C:\Users\jeffersondev\Documents\webtest\web-fe\docs\superpowers\specs\2026-10-31-flavorview-console-design.md` (sections 6.5, 6.5.1, 6.6).

## Global Constraints

- Every new operation is `@Roles(Role.ROOT)`; an owner gets `FORBIDDEN`.
- Listings take `pagination: PaginationInput` (nullable, defaults page 1 / take 20, max 100) and return `{ items, pageInfo: PageInfo }` built with `getSkip` / `formatResponse` from `src/utils/pagination.ts`.
- Counts use SQL `COUNT`, never `array.length` after loading rows; no query per row (no N+1).
- Everything deleted is excluded: deleted restaurants, deleted owners, and categories/dishes of deleted restaurants (not only rows deleted themselves).
- "Active restaurant" = `is_active = true AND status = 'active'`; "inactive" = any other non-deleted restaurant.
- Search uses `ILIKE` with `sanitizeSearchTerm` (escapes `\ % _`) and `ESCAPE '\'`.
- Imports are relative with `.js` (ESM `nodenext`); identifiers in English; arrow functions for helpers; no `any`; messages in `src/utils/constants.ts`.
- Do not commit unless the user asks (user rule); each task ends with a checkpoint instead.
- Verification commands from `web-be/`: `npx tsc --noEmit -p tsconfig.json`, `yarn -s test`, `yarn -s test:e2e`, `yarn -s lint` (only the pre-existing `success.ts` warning is allowed).

## Review Focus

1. A soft-deleted owner of a deleted restaurant must not appear in `owners` nor count anywhere → covered in Task 2 and Task 4 tests.
2. Search terms with `%`, `_` or `\` must match literally, not as wildcards (`"50%"` finds "50% Off" only) → test in Task 3.
3. `restaurants(filter: { state: INACTIVE })` must include restaurants inactive by `status` (owner deactivated) as well as by `isActive` → test in Task 3.
4. An `updateRestaurant` / `updateCategory` call without `isActive` must not reactivate a disabled restaurant or category → regression tests in Task 1.
5. Dishes of a soft-deleted category, or of a category of a deleted restaurant, must not count in `dashboardStats.totalDishes` nor in `restaurantSummary` → live check in Task 6.

---

### Task 1: Remove the `isActive` default from the update inputs

**Files:**
- Modify: `src/restaurants/dto/create-restaurant.input.ts:109` (drop `defaultValue: true`)
- Modify: `src/categories/dto/create-category.input.ts:60` (drop `defaultValue: true`)
- Test: `src/common/graphql/input-defaults.spec.ts`

**Interfaces:**
- Produces: GraphQL `UpdateRestaurantInput.isActive` and `UpdateCategoryInput.isActive` (and their create counterparts) have no default value. Creating still defaults to active: `RestaurantService.create` relies on the DB default, `CategoriesService.create` already does `args.isActive ?? true`.

- [ ] **Step 1: Write the failing test** `src/common/graphql/input-defaults.spec.ts`: build the schema with `GraphQLSchemaBuilderModule` + `GraphQLSchemaFactory.create([RestaurantResolver, CategoriesResolver])` (as in the earlier schema check script) and assert
  ```ts
  const field = (type: string) => (schema.getType(type) as GraphQLInputObjectType).getFields().isActive;
  expect(field('UpdateRestaurantInput').defaultValue).toBeUndefined();
  expect(field('UpdateCategoryInput').defaultValue).toBeUndefined();
  ```
- [ ] **Step 2: Run** `npx vitest run src/common/graphql/input-defaults.spec.ts` → FAIL (`defaultValue` is `true`).
- [ ] **Step 3: Remove** `defaultValue: true` from both `isActive` `@Field` options (keep `nullable: true`; update the field `description` to say "active when omitted on creation").
- [ ] **Step 4: Run** the test → PASS; run `yarn -s test` → all pass.
- [ ] **Step 5: Checkpoint** (no commit unless asked).

### Task 2: `removeRestaurant` also removes its owner

**Files:**
- Modify: `src/users/services/users.service.ts` (add method)
- Modify: `src/restaurants/services/restaurant.service.ts:140-144`
- Test: `src/users/services/users.service.spec.ts`, `src/restaurants/services/restaurant.service.spec.ts`

**Interfaces:**
- Produces: `UsersService.softDeleteOwnerOfRestaurant(restaurantId: number, manager: EntityManager): Promise<void>` — soft-deletes the user with that `restaurantId` (no-op if none).
- Produces: `RestaurantService.remove(uuid)` keeps its signature and return `{ status: 'ok', uuid }`.

- [ ] **Step 1: Write failing tests**
  - users spec: `'soft-deletes the owner of a restaurant on the given manager'` → after the call, the owner row in the transaction repository has `deletedAt` set; `'does nothing when the restaurant has no owner'`.
  - restaurant spec: `'removes the restaurant and its owner in one transaction'` → `usersService.softDeleteOwnerOfRestaurant` called with `(restaurant.id, store.manager)`, restaurant `deletedAt` set, transaction committed; `'rolls back when the owner cannot be removed'` → mock rejects, restaurant `deletedAt` stays null, `rolledBack: true`. The spec's fake manager needs `softDelete(entity, { id })` that applies on commit (same pattern as its `update`).
- [ ] **Step 2: Run** `npx vitest run src/users src/restaurants` → the new tests FAIL.
- [ ] **Step 3: Implement** `softDeleteOwnerOfRestaurant` with `manager.getRepository(User).softDelete({ restaurantId })`; change `remove` to `findByUuid` then `runInTransaction(this.dataSource, async (manager) => { await manager.softDelete(Restaurant, { id }); await this.usersService.softDeleteOwnerOfRestaurant(id, manager); })`. Update the method comment: the owner is removed too, its email becomes free, its sessions stop working.
- [ ] **Step 4: Run** `yarn -s test` → PASS.
- [ ] **Step 5: Checkpoint.**

### Task 3: Root listing `restaurants(filter, pagination)`

**Files:**
- Modify: `src/utils/enums/restaurants.ts` (add enum)
- Create: `src/restaurants/dto/restaurants-filter.input.ts`
- Create: `src/restaurants/models/paginated-restaurants.model.ts`
- Modify: `src/restaurants/services/restaurant.service.ts`, `src/restaurants/resolvers/restaurant.resolver.ts`
- Test: `src/restaurants/services/restaurant.service.spec.ts`, `src/restaurants/resolvers/restaurant.resolver.spec.ts`

**Interfaces:**
- Produces: `enum RestaurantState { ACTIVE = 'active', INACTIVE = 'inactive' }` registered as GraphQL `RestaurantState`.
- Produces: `@InputType() RestaurantsFilterInput { search?: string (trimmed, MaxLength COLUMN_LENGTH.NAME); state?: RestaurantState (IsEnum) }`.
- Produces: `@ObjectType() PaginatedRestaurants { items: [Restaurant]; pageInfo: PageInfo }` (items carry `owner`).
- Produces: `RestaurantService.findPage(filter: RestaurantsFilterInput, pagination: PaginationInput): Promise<PaginatedRestaurants>` — query builder on `restaurant` with `leftJoinAndSelect('restaurant.owner', 'owner')`, `search` → `restaurant.name ILIKE :search ESCAPE '\'` with `%${sanitizeSearchTerm(search)}%`, `state` → the active condition from Global Constraints or its negation, order `restaurant.createdAt DESC, restaurant.id DESC`, `skip`/`take`, `getManyAndCount`.
- Produces: GraphQL `restaurants(filter: RestaurantsFilterInput, pagination: PaginationInput): PaginatedRestaurants!` with `@Roles(Role.ROOT)`; defaults like `myCategories` (`new RestaurantsFilterInput()`, `new PaginationInput()`).

- [ ] **Step 1: Write failing tests**
  - resolver spec: roles of `restaurants` = `[Role.ROOT]`; defaults passed to `findPage` when args are omitted.
  - service spec (fake `createQueryBuilder` recording `where`/`andWhere` calls and returning `[rows, total]`): `'escapes LIKE wildcards in the search'` → parameter equals `'%50\\%%'` for `search: '50%'`; `'filters inactive by isActive or status'` → the `andWhere` SQL for `INACTIVE` is `NOT (restaurant.isActive = true AND restaurant.status = :active)`; `'returns pageInfo'` → `{ total: 3, currentPage: 1, nextPage: 2, prevPage: null, lastPage: 2 }` for take 2.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the enum, input, model, `findPage`, resolver query.
- [ ] **Step 4: Run** `yarn -s test` → PASS.
- [ ] **Step 5: Checkpoint.**

### Task 4: Root listing `owners(filter, pagination)`

**Files:**
- Create: `src/users/dto/owners-filter.input.ts`, `src/users/models/paginated-users.model.ts`
- Modify: `src/users/services/users.service.ts`, `src/users/resolvers/users.resolver.ts` (currently empty), `src/users/users.module.ts` (register `UsersResolver`)
- Test: `src/users/services/users.service.spec.ts`, `src/users/resolvers/users.resolver.spec.ts`

**Interfaces:**
- Produces: `OwnersFilterInput { search?: string; isActive?: boolean }`; `PaginatedUsers { items: [User]; pageInfo: PageInfo }` (items carry `restaurant`).
- Produces: `UsersService.findOwnersPage(filter: OwnersFilterInput, pagination: PaginationInput): Promise<PaginatedUsers>` — `user` joined to `role` (inner, `role.value = 'owner'`) and `leftJoinAndSelect` `restaurant`; `search` matches `first_name || ' ' || last_name` or `email` (ILIKE, escaped); `isActive` filters `user.isActive`; soft-deleted users excluded (query builder default); order `user.createdAt DESC, user.id DESC`.
- Produces: `UsersResolver` with `owners(filter: OwnersFilterInput, pagination: PaginationInput): PaginatedUsers!`, `@Roles(Role.ROOT)`.

- [ ] **Step 1: Write failing tests** — resolver: roles `[Role.ROOT]`, defaults; service: role restricted to owner (the `where` on `role.value` uses `Role.OWNER`), escaped search parameter, `isActive: false` adds `user.isActive = :isActive`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `yarn -s test` → PASS. **Step 5: Checkpoint.**

### Task 5: Root listing `categories(filter, pagination)`

**Files:**
- Create: `src/categories/dto/categories-filter.input.ts`, `src/categories/models/category-overview.model.ts`
- Modify: `src/categories/services/categories.service.ts`, `src/categories/resolvers/categories.resolve.ts`
- Test: `src/categories/services/categories.service.spec.ts`, `src/categories/resolvers/categories.resolver.spec.ts`

**Interfaces:**
- Produces: `CategoriesFilterInput { restaurantUuid?: string (IsUUID UUID_VERSION) }`.
- Produces: `@ObjectType() CategoryOverview { category: Category (with restaurant); dishesCount: Int }` and `@ObjectType() PaginatedCategoryOverviews { items: [CategoryOverview]; pageInfo: PageInfo }`.
- Produces: `CategoriesService.findOverviewPage(filter, pagination): Promise<PaginatedCategoryOverviews>` — `category` inner join `restaurant` (deleted restaurants excluded), optional `restaurant.uuid = :restaurantUuid`, dish count via a correlated subquery `COUNT(*)` of `dishes` with `deleted_at IS NULL` and `category_id = category.id` (`addSelect(..., 'dishes_count')`, read with `getRawAndEntities`), order `restaurant.name ASC, category.sortOrder ASC, category.id ASC`.
- Produces: GraphQL `categories(filter: CategoriesFilterInput, pagination: PaginationInput): PaginatedCategoryOverviews!`, `@Roles(Role.ROOT)`.

- [ ] **Step 1: Write failing tests** — resolver: roles `[Role.ROOT]` (and `myCategories` stays `[Role.OWNER]`); service: maps raw `dishes_count` strings to numbers (`'3'` → `3`) aligned with entities by index; `restaurantUuid` filter applied.
- [ ] **Step 2–4:** run → FAIL, implement, run `yarn -s test` → PASS. **Step 5: Checkpoint.**

### Task 6: Console module: `restaurantSummary` and `dashboardStats`

**Files:**
- Create: `src/console/console.module.ts`, `src/console/services/console.service.ts`, `src/console/resolvers/console.resolver.ts`, `src/console/models/restaurant-summary.model.ts`, `src/console/models/dashboard-stats.model.ts`
- Modify: `src/restaurants/services/restaurant.service.ts`, `src/categories/services/categories.service.ts`, `src/dishes/services/dishes.service.ts` (count methods), `src/app.module.ts` (import `ConsoleModule`)
- Test: `src/console/services/console.service.spec.ts`, `src/console/resolvers/console.resolver.spec.ts`

**Interfaces:**
- Produces (counts, all SQL `COUNT`):
  - `RestaurantService.countByState(): Promise<{ active: number; inactive: number }>` (non-deleted, active definition from Global Constraints).
  - `RestaurantService.findLatest(limit: number): Promise<Restaurant[]>` (non-deleted, `createdAt DESC`, with `owner`).
  - `CategoriesService.countByRestaurant(restaurantId: number): Promise<{ total: number; active: number }>`.
  - `DishesService.countByRestaurant(restaurantId: number): Promise<{ total: number; available: number }>` (non-deleted dishes of non-deleted categories of that restaurant).
  - `DishesService.countAll(): Promise<number>` (non-deleted dishes whose category and restaurant are not deleted).
- Produces: `RestaurantSummary { categoriesCount: Int; activeCategoriesCount: Int; dishesCount: Int; availableDishesCount: Int }`; `DashboardStats { activeRestaurants: Int; inactiveRestaurants: Int; totalDishes: Int; latestRestaurants: [Restaurant] }`.
- Produces: `ConsoleService.getRestaurantSummary(uuid: string)` (resolves the restaurant with `RestaurantService.findByUuid`, so unknown → `Restaurant not found`), `ConsoleService.getDashboardStats()` with `LATEST_RESTAURANTS_LIMIT = 5` in constants; GraphQL `restaurantSummary(uuid: String!)` (ParseUUIDPipe v4) and `dashboardStats`, both `@Roles(Role.ROOT)`. `ConsoleModule` imports `RestaurantsModule`, `CategoriesModule`, `DishesModule` (export `DishesService` already; export `CategoriesService` already).

- [ ] **Step 1: Write failing tests** — resolver roles `[Role.ROOT]` for both; service composes: `getDashboardStats()` returns `{ activeRestaurants: 3, inactiveRestaurants: 1, totalDishes: 12, latestRestaurants }` from mocked counts and calls `findLatest(5)`; `getRestaurantSummary` throws `NotFoundException` when `findByUuid` throws.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS.
- [ ] **Step 5: Live verification against Postgres** (temporary script in the repo root, deleted afterwards, as done for dishes): as root create 2 restaurants (with owners), categories and dishes; soft-delete one dish, one category with dishes, and one restaurant with `removeRestaurant`; deactivate one owner. Expect: `dashboardStats` counts exclude everything deleted and count the owner-deactivated restaurant as inactive; `restaurants(state: INACTIVE)` returns it; `owners` does not list the removed restaurant's owner; signing up a new restaurant with that owner's email succeeds; an owner session gets `FORBIDDEN` on every new query; `search: "%"` returns nothing unexpected. Clean up the data afterwards.
- [ ] **Step 6: Regenerate the SDL** by starting the API once in development (`yarn start:dev`, stop it) so `src/schema.graphql` contains the new operations; run `yarn -s test`, `yarn -s test:e2e`, `yarn -s lint`.
- [ ] **Step 7: Checkpoint.**

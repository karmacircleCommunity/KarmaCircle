# Products Module (removed)

Superseded 2026-12-02: the `products` module (`src/modules/products/`), its routes (`POST /product/addproduct`, `GET /product/allproducts`, `GET /product/:productSlug`, `POST /product/cart/add`), the `products` table and the `users.cart` column were removed.
Migration `0006_drop_unused_data.sql` drops the table and the column.

Why: no page of the website called any of these routes, and the shop they were built for was taken down (see the web app's `donate-shop-trending` spec).
KarmaCircle's rule is that every piece of stored data has a stated purpose, and these had none.

Do not bring back a product catalogue or a cart without a page that uses it and a written statement of what it stores and why.

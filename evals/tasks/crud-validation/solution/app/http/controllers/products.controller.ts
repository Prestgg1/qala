import { resource } from "@qala/core";
import { Product } from "../../domain/product";

export const ProductsController = resource(Product, { filters: ["inStock"], defaultOrder: ["createdAt", "asc"], auth: true });

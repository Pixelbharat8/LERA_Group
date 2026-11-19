package com.lera.academy_service.controller;

import com.lera.academy_service.entity.BookstoreOrder;
import com.lera.academy_service.entity.BookstoreProduct;
import com.lera.academy_service.repository.BookstoreOrderRepository;
import com.lera.academy_service.repository.BookstoreProductRepository;
import com.lera.academy_service.repository.TeacherRepository;
import com.lera.academy_service.security.AcademyRoles;
import com.lera.academy_service.security.AuthUser;
import com.lera.academy_service.security.CurrentUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Bookstore products + orders — now DB-backed (was an in-memory stub). Categories are derived
 * from product.category; inventory is product stock.
 */
@RestController
@RequestMapping("/api/bookstore")
@PreAuthorize(AcademyRoles.STAFF)
public class BookstoreController {

    private static final String ADMIN = "hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','ACCOUNTANT')";

    private final BookstoreProductRepository products;
    private final BookstoreOrderRepository orders;
    private final ObjectMapper objectMapper;
    private final TeacherRepository teachers;

    public BookstoreController(BookstoreProductRepository products, BookstoreOrderRepository orders,
                               ObjectMapper objectMapper, TeacherRepository teachers) {
        this.products = products;
        this.orders = orders;
        this.objectMapper = objectMapper;
        this.teachers = teachers;
    }

    // ---- products ----

    @GetMapping("/products")
    public ResponseEntity<List<BookstoreProduct>> getProducts(@RequestParam(required = false) String category,
                                                              @RequestParam(required = false) Boolean activeOnly) {
        List<BookstoreProduct> list;
        if (category != null && !category.isBlank()) list = products.findByCategoryOrderByNameAsc(category);
        else if (Boolean.TRUE.equals(activeOnly)) list = products.findByActiveTrueOrderByNameAsc();
        else list = products.findAllByOrderByNameAsc();
        return ResponseEntity.ok(list);
    }

    @GetMapping("/products/{id}")
    public ResponseEntity<BookstoreProduct> getProduct(@PathVariable UUID id) {
        return products.findById(id).map(ResponseEntity::ok).orElse(ResponseEntity.notFound().build());
    }

    @PostMapping("/products")
    @PreAuthorize(ADMIN)
    public ResponseEntity<BookstoreProduct> createProduct(@Valid @RequestBody BookstoreProduct p) {
        p.setId(null);
        return ResponseEntity.ok(products.save(p));
    }

    @PutMapping("/products/{id}")
    @PreAuthorize(ADMIN)
    public ResponseEntity<BookstoreProduct> updateProduct(@PathVariable UUID id, @Valid @RequestBody BookstoreProduct body) {
        return products.findById(id).map(p -> {
            p.setName(body.getName());
            p.setDescription(body.getDescription());
            p.setCategory(body.getCategory());
            p.setPrice(body.getPrice());
            p.setStock(body.getStock());
            p.setImage(body.getImage());
            if (body.getActive() != null) p.setActive(body.getActive());
            return ResponseEntity.ok(products.save(p));
        }).orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/products/{id}")
    @PreAuthorize(ADMIN)
    public ResponseEntity<Void> deleteProduct(@PathVariable UUID id) {
        if (!products.existsById(id)) return ResponseEntity.notFound().build();
        products.deleteById(id);
        return ResponseEntity.noContent().build();
    }

    // ---- categories (derived from products) ----

    @GetMapping("/categories")
    public ResponseEntity<List<Map<String, Object>>> getCategories() {
        List<Map<String, Object>> out = products.distinctCategories().stream().map(c -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c);
            m.put("name", c);
            return m;
        }).toList();
        return ResponseEntity.ok(out);
    }

    // ---- orders ----

    @GetMapping("/orders")
    @PreAuthorize(ADMIN)
    public ResponseEntity<List<BookstoreOrder>> getOrders(@RequestParam(required = false) String status) {
        return ResponseEntity.ok(status != null && !status.isBlank()
                ? orders.findByStatusOrderByCreatedAtDesc(status) : orders.findAllByOrderByCreatedAtDesc());
    }

    @GetMapping("/orders/{id}")
    public ResponseEntity<BookstoreOrder> getOrder(@PathVariable UUID id) {
        return orders.findById(id).map(ResponseEntity::ok).orElse(ResponseEntity.notFound().build());
    }

    @PostMapping("/orders")
    public ResponseEntity<BookstoreOrder> createOrder(@RequestBody Map<String, Object> req) {
        BookstoreOrder o = new BookstoreOrder();
        // Who the order is for. Staff taking an order at the counter may name the customer; the
        // shop page sends neither field, and those orders used to be saved with no customer at all.
        // In that case the customer is the signed-in user, taken from the token — never the body.
        String namedCustomer = req.get("customerName") != null ? req.get("customerName").toString().trim() : "";
        UUID namedCustomerId = null;
        if (req.get("customerId") != null) {
            try { namedCustomerId = UUID.fromString(req.get("customerId").toString()); } catch (IllegalArgumentException ignored) {}
        }
        AuthUser me = CurrentUser.get().orElse(null);
        if (!namedCustomer.isEmpty() || namedCustomerId != null) {
            o.setCustomerName(namedCustomer.isEmpty() ? null : namedCustomer);
            o.setCustomerId(namedCustomerId);
        } else if (me != null && me.getUserId() != null) {
            o.setCustomerId(me.getUserId());
            o.setCustomerName(callerDisplayName(me));
        }
        if (me != null) o.setCenterId(me.getCenterId());
        Object items = req.get("items");
        if (items != null) {
            try { o.setItemsJson(objectMapper.writeValueAsString(items)); }
            catch (Exception e) { o.setItemsJson(items.toString()); }
        }

        // The cart posts each line's price AND the total it worked out. Neither can be trusted:
        // price the order from the stored product rows instead, the way InvoiceServiceImpl does.
        BigDecimal computed = priceFromStoredProducts(items);
        BigDecimal claimed = null;
        if (req.get("total") != null) claimed = new BigDecimal(req.get("total").toString());
        else if (req.get("totalAmount") != null) claimed = new BigDecimal(req.get("totalAmount").toString());

        if (computed != null) {
            if (claimed != null && claimed.compareTo(computed) != 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Order total " + claimed + " does not match the catalogue price of its items ("
                                + computed + ")");
            }
            o.setTotalAmount(computed);
        } else {
            // No priceable items (an empty or unrecognised cart) — keep what was sent, if anything.
            o.setTotalAmount(claimed);
        }

        o.setStatus("PENDING");
        return ResponseEntity.ok(orders.save(o));
    }

    /**
     * A name for the signed-in user. The token carries an id and an email but no name, so use the
     * teacher profile's display name when there is one and the account email otherwise.
     */
    private String callerDisplayName(AuthUser me) {
        String name = teachers.findByUserId(me.getUserId())
                .map(t -> t.getDisplayName())
                .filter(n -> n != null && !n.isBlank())
                .orElse(null);
        return name != null ? name : me.getEmail();
    }

    /**
     * Sum quantity x the product's stored price. Returns null when no line could be priced, so the
     * caller can tell "this cart is worth zero" apart from "nothing here was recognised".
     */
    @SuppressWarnings("unchecked")
    private BigDecimal priceFromStoredProducts(Object items) {
        if (!(items instanceof List<?> lines) || lines.isEmpty()) return null;
        BigDecimal total = BigDecimal.ZERO;
        boolean pricedAnything = false;
        for (Object line : lines) {
            if (!(line instanceof Map<?, ?> map)) continue;
            Object rawId = map.get("productId");
            if (rawId == null) continue;
            UUID productId;
            try {
                productId = UUID.fromString(rawId.toString().trim());
            } catch (IllegalArgumentException ignored) {
                continue;
            }
            BookstoreProduct product = products.findById(productId).orElse(null);
            if (product == null || product.getPrice() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Order references a product that is not on sale: " + rawId);
            }
            int quantity = 1;
            Object rawQty = map.get("quantity");
            if (rawQty != null) {
                try {
                    quantity = Integer.parseInt(rawQty.toString().trim());
                } catch (NumberFormatException ignored) {
                    quantity = 1;
                }
            }
            if (quantity <= 0) continue;
            total = total.add(product.getPrice().multiply(BigDecimal.valueOf(quantity)));
            pricedAnything = true;
        }
        return pricedAnything ? total : null;
    }

    @PostMapping("/orders/{id}/status")
    @PreAuthorize(ADMIN)
    public ResponseEntity<BookstoreOrder> setOrderStatus(@PathVariable UUID id, @RequestBody Map<String, Object> body) {
        return orders.findById(id).map(o -> {
            if (body.get("status") != null) {
                o.setStatus(body.get("status").toString());
                if ("FULFILLED".equals(o.getStatus()) || "PAID".equals(o.getStatus())) o.setCompletedAt(java.time.LocalDateTime.now());
            }
            return ResponseEntity.ok(orders.save(o));
        }).orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/orders/{id}")
    @PreAuthorize(ADMIN)
    public ResponseEntity<Void> deleteOrder(@PathVariable UUID id) {
        if (!orders.existsById(id)) return ResponseEntity.notFound().build();
        orders.deleteById(id);
        return ResponseEntity.noContent().build();
    }

    // ---- inventory (= product stock) ----

    @GetMapping("/inventory")
    public ResponseEntity<List<BookstoreProduct>> inventory() {
        return ResponseEntity.ok(products.findAllByOrderByNameAsc());
    }

    @PostMapping("/inventory/{productId}/adjust")
    @PreAuthorize(ADMIN)
    public ResponseEntity<BookstoreProduct> adjustStock(@PathVariable UUID productId, @RequestBody Map<String, Object> body) {
        return products.findById(productId).map(p -> {
            int cur = p.getStock() != null ? p.getStock() : 0;
            try {
                if (body.get("stock") != null) p.setStock(Integer.parseInt(body.get("stock").toString()));
                else if (body.get("delta") != null) p.setStock(cur + Integer.parseInt(body.get("delta").toString()));
            } catch (NumberFormatException e) {
                // Non-numeric stock/delta is a client error, not a 500.
                return ResponseEntity.badRequest().<BookstoreProduct>build();
            }
            return ResponseEntity.ok(products.save(p));
        }).orElse(ResponseEntity.notFound().build());
    }

    // ---- stats ----

    @GetMapping("/stats")
    public ResponseEntity<Map<String, Object>> stats() {
        List<BookstoreProduct> all = products.findAllByOrderByNameAsc();
        BigDecimal inventoryValue = all.stream()
                .filter(p -> p.getPrice() != null && p.getStock() != null)
                .map(p -> p.getPrice().multiply(BigDecimal.valueOf(p.getStock())))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("totalProducts", all.size());
        s.put("totalCategories", products.distinctCategories().size());
        s.put("totalOrders", orders.count());
        s.put("pendingOrders", orders.countByStatus("PENDING"));
        s.put("lowStock", products.countByStockLessThan(5));
        s.put("totalInventoryValue", inventoryValue);
        return ResponseEntity.ok(s);
    }
}

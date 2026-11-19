package com.lera.academy_service.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lera.academy_service.entity.BookstoreOrder;
import com.lera.academy_service.entity.BookstoreProduct;
import com.lera.academy_service.entity.Teacher;
import com.lera.academy_service.repository.TeacherRepository;
import com.lera.academy_service.security.AuthUser;
import org.junit.jupiter.api.AfterEach;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import com.lera.academy_service.repository.BookstoreOrderRepository;
import com.lera.academy_service.repository.BookstoreProductRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.ResponseEntity;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BookstoreControllerTest {

    @Mock private BookstoreProductRepository products;
    @Mock private BookstoreOrderRepository orders;
    @Mock private ObjectMapper objectMapper;
    @Mock private TeacherRepository teachers;
    @InjectMocks private BookstoreController controller;

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    private static UUID signIn(String email) {
        UUID userId = UUID.randomUUID();
        AuthUser user = AuthUser.builder().userId(userId).roleName("TEACHER").email(email).build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, List.of()));
        return userId;
    }

    /**
     * The shop page posts only the cart, so every order it placed was saved with no customer.
     * The customer is the signed-in user, read from the token.
     */
    @Test
    void createOrder_withNoCustomerInTheBody_recordsTheSignedInUser() {
        UUID userId = signIn("co.lan@example.test");
        Teacher teacher = new Teacher();
        teacher.setDisplayName("Cô Lan");
        when(teachers.findByUserId(userId)).thenReturn(Optional.of(teacher));
        when(orders.save(any())).thenAnswer(i -> i.getArgument(0));

        BookstoreOrder saved = controller.createOrder(new HashMap<>()).getBody();

        assertEquals(userId, saved.getCustomerId());
        assertEquals("Cô Lan", saved.getCustomerName());
    }

    @Test
    void createOrder_forAUserWithNoTeacherProfile_fallsBackToTheAccountEmail() {
        UUID userId = signIn("office@example.test");
        when(teachers.findByUserId(userId)).thenReturn(Optional.empty());
        when(orders.save(any())).thenAnswer(i -> i.getArgument(0));

        BookstoreOrder saved = controller.createOrder(new HashMap<>()).getBody();

        assertEquals(userId, saved.getCustomerId());
        assertEquals("office@example.test", saved.getCustomerName());
    }

    /** Staff taking an order at the counter may still name the customer it is for. */
    @Test
    void createOrder_keepsACustomerNamedByStaff() {
        signIn("office@example.test");
        when(orders.save(any())).thenAnswer(i -> i.getArgument(0));
        Map<String, Object> body = new HashMap<>();
        body.put("customerName", "Nguyễn Văn An");

        BookstoreOrder saved = controller.createOrder(body).getBody();

        assertEquals("Nguyễn Văn An", saved.getCustomerName());
        assertNull(saved.getCustomerId());
        verify(teachers, never()).findByUserId(any());
    }

    @Test
    void adjustStock_nonNumericValue_returns400NotServerError() {
        UUID id = UUID.randomUUID();
        when(products.findById(id)).thenReturn(Optional.of(new BookstoreProduct()));

        ResponseEntity<BookstoreProduct> resp = controller.adjustStock(id, Map.of("stock", "abc"));

        assertEquals(400, resp.getStatusCode().value());
        verify(products, never()).save(any());
    }

    @Test
    void adjustStock_validDelta_appliesToCurrentStock() {
        UUID id = UUID.randomUUID();
        BookstoreProduct p = new BookstoreProduct();
        p.setStock(5);
        when(products.findById(id)).thenReturn(Optional.of(p));
        when(products.save(any())).thenAnswer(i -> i.getArgument(0));

        ResponseEntity<BookstoreProduct> resp = controller.adjustStock(id, Map.of("delta", "3"));

        assertEquals(200, resp.getStatusCode().value());
        assertEquals(8, resp.getBody().getStock());
    }

    @Test
    void adjustStock_missingProduct_returns404() {
        UUID id = UUID.randomUUID();
        when(products.findById(id)).thenReturn(Optional.empty());

        ResponseEntity<BookstoreProduct> resp = controller.adjustStock(id, Map.of("stock", "10"));

        assertEquals(404, resp.getStatusCode().value());
    }
}

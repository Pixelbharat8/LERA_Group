package com.lera.identity_service.config;

import com.lera.identity_service.security.JwtAuthenticationFilter;
import com.lera.identity_service.security.PermissionGateFilter;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import jakarta.servlet.http.HttpServletResponse;
import java.util.Arrays;
import java.util.List;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    /**
     * Browser origins allowed to send credentialed requests. Deployed profiles override this
     * (see application-prod.properties) so a localhost origin is never trusted against the
     * live API — this CORS config sets allowCredentials=true, so a trusted
     * http://localhost:3000 would let anything bound to that port on a user's machine call
     * the API with their cookies. capacitor:// and ionic:// are app schemes, not network
     * origins, so they stay allowed in production for the mobile shell.
     */
    @Value("${lera.cors.allowed-origins:http://localhost:3000,http://127.0.0.1:3000,capacitor://localhost,ionic://localhost,https://*.leraacademy.edu.vn}")
    private List<String> allowedOrigins;

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final PermissionGateFilter permissionGateFilter;

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            .csrf(csrf -> csrf.disable())
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                // Swagger/OpenAPI endpoints
                .requestMatchers("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**", "/v3/api-docs.yaml", "/api-docs/**", "/api-docs").permitAll()
                // Auth endpoints (public)
                .requestMatchers("/api/auth/login", "/api/auth/register", "/api/auth/provision-user", "/api/auth/set-password-link", "/api/auth/send-set-password-email", "/api/auth/health", "/api/auth/refresh", "/api/auth/logout").permitAll()
                .requestMatchers("/api/auth/forgot-password", "/api/auth/reset-password").permitAll()
                // Health aggregator (public — used by ops dashboards)
                .requestMatchers("/api/health", "/api/health/**").permitAll()
                // Public read-only: centers list and website settings
                .requestMatchers(HttpMethod.GET, "/api/centers").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/centers/active").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/centers/code/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/website-settings/**").permitAll()
                // Actuator (health checks)
                .requestMatchers("/actuator/health", "/actuator/info", "/actuator/prometheus").permitAll() // prometheus: scraped on the internal network only — service ports are never published (see docker-compose.https.yml)
                .requestMatchers("/actuator/**").authenticated()
                // Everything else requires authentication
                .anyRequest().authenticated()
            )
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint((request, response, authException) -> {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"success\":false,\"message\":\"Authentication required\"}");
                })
            )
            .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterAfter(permissionGateFilter, JwtAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        // Restrict CORS to known frontend origins — configured per profile.
        configuration.setAllowedOriginPatterns(allowedOrigins);
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With", "X-User-Id"));
        configuration.setExposedHeaders(List.of("Authorization"));
        configuration.setAllowCredentials(true);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}

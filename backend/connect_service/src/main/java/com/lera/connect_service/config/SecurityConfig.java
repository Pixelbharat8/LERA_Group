package com.lera.connect_service.config;

import com.lera.connect_service.security.InternalServiceAuthFilter;
import com.lera.connect_service.security.JwtAuthenticationFilter;
import com.lera.connect_service.security.PermissionGateFilter;

import java.util.Arrays;
import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.core.env.Environment;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import jakarta.servlet.http.HttpServletResponse;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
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
    private final InternalServiceAuthFilter internalServiceAuthFilter;
    private final Environment environment;

    public SecurityConfig(
            PermissionGateFilter permissionGateFilter, JwtAuthenticationFilter jwtAuthenticationFilter,
            InternalServiceAuthFilter internalServiceAuthFilter,
            Environment environment) {
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.permissionGateFilter = permissionGateFilter;
        this.internalServiceAuthFilter = internalServiceAuthFilter;
        this.environment = environment;
    }

    private boolean isProdProfile() {
        for (String p : environment.getActiveProfiles()) {
            // Treat docker/staging as production-hardened too: deployment runs with
            // SPRING_PROFILES_ACTIVE=docker, so swagger and the public notification-trigger
            // path must be locked down there, not only under the literal "prod" profile.
            if ("prod".equalsIgnoreCase(p) || "docker".equalsIgnoreCase(p) || "staging".equalsIgnoreCase(p)) {
                return true;
            }
        }
        return false;
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        boolean prod = isProdProfile();
        http
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .csrf(csrf -> csrf.disable())
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> {
                // prometheus: scraped on the internal network only — service ports are never published (see docker-compose.https.yml)
                auth.requestMatchers("/actuator/health", "/actuator/info", "/actuator/prometheus").permitAll();
                auth.requestMatchers("/api/public/**").permitAll();
                auth.requestMatchers("/actuator/**").authenticated();
                if (prod) {
                    auth.requestMatchers("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**").authenticated();
                } else {
                    auth.requestMatchers("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**").permitAll();
                }
                // Other services call POST /api/notifications/trigger without an end-user JWT; allow in non-prod only.
                if (!prod) {
                    auth.requestMatchers(HttpMethod.POST, "/api/notifications/trigger", "/api/notifications/trigger/**").permitAll();
                }
                // Handshake is HTTP GET /ws/...; require a valid JWT (see filter query-string support).
                auth.requestMatchers("/ws/**").authenticated();
                auth.anyRequest().authenticated();
            })
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint((request, response, authException) -> {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"success\":false,\"message\":\"Authentication required\"}");
                })
            )
            .addFilterBefore(internalServiceAuthFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
            // Must run AFTER authentication: the gate reads the caller from the
            // SecurityContext, which the JWT filter has not populated before this point.
            .addFilterAfter(permissionGateFilter, JwtAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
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

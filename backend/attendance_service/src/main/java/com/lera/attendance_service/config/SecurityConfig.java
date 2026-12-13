package com.lera.attendance_service.config;

import com.lera.attendance_service.security.InternalApiKeyAuthFilter;
import com.lera.attendance_service.security.JwtAuthenticationFilter;
import com.lera.attendance_service.security.PermissionGateFilter;

import java.util.Arrays;
import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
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
     * the API with their cookies.
     */
    @Value("${lera.cors.allowed-origins:http://localhost:3000,http://127.0.0.1:3000,https://*.leraacademy.edu.vn}")
    private List<String> allowedOrigins;

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final InternalApiKeyAuthFilter internalApiKeyAuthFilter;
    private final PermissionGateFilter permissionGateFilter;

    public SecurityConfig(
            JwtAuthenticationFilter jwtAuthenticationFilter, InternalApiKeyAuthFilter internalApiKeyAuthFilter,
            PermissionGateFilter permissionGateFilter) {
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.internalApiKeyAuthFilter = internalApiKeyAuthFilter;
        this.permissionGateFilter = permissionGateFilter;
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .csrf(csrf -> csrf.disable())
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/actuator/health", "/actuator/info", "/actuator/prometheus").permitAll() // prometheus: scraped on the internal network only — service ports are never published (see docker-compose.https.yml)
                .requestMatchers("/actuator/**").authenticated()
                .requestMatchers("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**").permitAll()
                // Internal service-to-service endpoints require the X-Internal-Key, which the
                // InternalApiKeyAuthFilter validates and grants ROLE_INTERNAL. permitAll() here
                // bypassed that filter entirely, exposing /api/internal/** to anyone.
                .requestMatchers("/api/internal/**").hasAuthority("ROLE_INTERNAL")
                .anyRequest().authenticated()
            )
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint((request, response, authException) -> {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"success\":false,\"message\":\"Authentication required\"}");
                })
            )
            .addFilterBefore(internalApiKeyAuthFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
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

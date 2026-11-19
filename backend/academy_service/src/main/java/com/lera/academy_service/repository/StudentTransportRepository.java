package com.lera.academy_service.repository;

import com.lera.academy_service.entity.StudentTransport;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface StudentTransportRepository extends JpaRepository<StudentTransport, UUID> {

    /** A student's transport registrations, newest first. */
    java.util.List<StudentTransport> findByStudentIdOrderByCreatedAtDesc(UUID studentId);
}

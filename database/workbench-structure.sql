-- MySQL dump 10.13  Distrib 8.4.13, for Linux (x86_64)
--
-- Host: 127.0.0.1    Database: college_erp
-- ------------------------------------------------------
-- Server version	8.4.13-0ubuntu0.26.04.1

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `course_fee_structures`
--

DROP TABLE IF EXISTS `course_fee_structures`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `course_fee_structures` (
  `fee_structure_id` int NOT NULL AUTO_INCREMENT,
  `course_id` int NOT NULL,
  `academic_year` varchar(32) NOT NULL,
  `version_no` int NOT NULL,
  `total_fee` decimal(12,2) NOT NULL,
  `installment_count` int NOT NULL DEFAULT '12',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`fee_structure_id`),
  UNIQUE KEY `course_id` (`course_id`,`academic_year`,`version_no`),
  CONSTRAINT `course_fee_structures_ibfk_1` FOREIGN KEY (`course_id`) REFERENCES `courses` (`course_id`),
  CONSTRAINT `course_fee_structures_chk_1` CHECK ((char_length(trim(`academic_year`)) > 0)),
  CONSTRAINT `course_fee_structures_chk_2` CHECK ((`version_no` > 0)),
  CONSTRAINT `course_fee_structures_chk_3` CHECK (((`total_fee` >= 0) and (`total_fee` = floor(`total_fee`)))),
  CONSTRAINT `course_fee_structures_chk_4` CHECK ((`installment_count` = 12)),
  CONSTRAINT `course_fee_structures_chk_5` CHECK ((`is_active` in (0,1)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `courses`
--

DROP TABLE IF EXISTS `courses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `courses` (
  `course_id` int NOT NULL AUTO_INCREMENT,
  `course_name` varchar(255) NOT NULL,
  `duration_months` int NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`course_id`),
  UNIQUE KEY `course_name` (`course_name`),
  CONSTRAINT `courses_chk_1` CHECK ((char_length(trim(`course_name`)) > 0)),
  CONSTRAINT `courses_chk_2` CHECK ((`duration_months` > 0)),
  CONSTRAINT `courses_chk_3` CHECK ((`is_active` in (0,1)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `students`
--

DROP TABLE IF EXISTS `students`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `students` (
  `student_id` int NOT NULL AUTO_INCREMENT,
  `registration_no` varchar(255) NOT NULL,
  `first_name` varchar(255) NOT NULL,
  `last_name` varchar(255) NOT NULL,
  `date_of_birth` blob NOT NULL,
  `gender` varchar(64) NOT NULL,
  `phone` blob NOT NULL,
  `email` varchar(254) DEFAULT NULL,
  `address` blob NOT NULL,
  `guardian_name` varchar(255) NOT NULL,
  `guardian_phone` blob NOT NULL,
  `course_id` int NOT NULL,
  `enrollment_date` date NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`student_id`),
  UNIQUE KEY `registration_no` (`registration_no`),
  KEY `course_id` (`course_id`),
  CONSTRAINT `students_ibfk_1` FOREIGN KEY (`course_id`) REFERENCES `courses` (`course_id`),
  CONSTRAINT `students_chk_1` CHECK ((char_length(trim(`registration_no`)) > 0)),
  CONSTRAINT `students_chk_10` CHECK ((`is_active` in (0,1))),
  CONSTRAINT `students_chk_2` CHECK ((char_length(trim(`first_name`)) > 0)),
  CONSTRAINT `students_chk_3` CHECK ((char_length(trim(`last_name`)) > 0)),
  CONSTRAINT `students_chk_4` CHECK ((char_length(trim(`gender`)) > 0)),
  CONSTRAINT `students_chk_5` CHECK ((char_length(trim(`guardian_name`)) > 0)),
  CONSTRAINT `students_chk_6` CHECK ((length(`date_of_birth`) > 0)),
  CONSTRAINT `students_chk_7` CHECK ((length(`phone`) > 0)),
  CONSTRAINT `students_chk_8` CHECK ((length(`address`) > 0)),
  CONSTRAINT `students_chk_9` CHECK ((length(`guardian_phone`) > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-12-15 13:07:07

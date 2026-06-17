import React, { useRef } from 'react';
import { StyleSheet, View, TouchableOpacity, Text, Modal, Linking } from 'react-native';
import { CameraView as ExpoCameraView, useCameraPermissions } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';

export default function CameraModal({ visible, onClose, onSnap }) {
  const cameraRef = useRef(null);
  const [permission, requestPermission] = useCameraPermissions();

  // Permissions not yet resolved — render nothing until we know the state
  if (!permission) return <View />;

  // Permission denied or not yet granted
  if (!permission.granted) {
    return (
      <Modal visible={visible} animationType="slide">
        <View style={styles.permissionContainer}>
          <Text style={styles.permissionIcon}>📷</Text>

          <Text style={styles.permissionTitle}>Camera Access Needed</Text>

          <Text style={styles.permissionText}>
            {permission.canAskAgain
              ? 'Camera access is required to scan text from images.'
              : 'Camera permission was denied. Please enable it in your device Settings to use this feature.'}
          </Text>

          {permission.canAskAgain ? (
            <TouchableOpacity style={styles.snapButton} onPress={requestPermission}>
              <Text style={styles.snapText}>Grant Permission</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.snapButton} onPress={() => Linking.openSettings()}>
              <Text style={styles.snapText}>Open Settings</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.closeButton, { position: 'relative', top: 30, left: 0 }]}
            onPress={onClose}
          >
            <Text style={styles.buttonText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    );
  }

  return (
    <Modal visible={visible} animationType="slide">
      <View style={styles.container}>
        <ExpoCameraView
          style={StyleSheet.absoluteFillObject}
          ref={cameraRef}
          facing="back"
        />

        <View style={styles.overlay}>
          <TouchableOpacity style={styles.closeButton} onPress={onClose}>
            <Text style={styles.buttonText}>✕</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.snapButton}
            onPress={async () => {
              if (cameraRef.current) {
                // 1. Take the original high-res photo
                const photo = await cameraRef.current.takePictureAsync();

                // 2. Resize and compress to fix the 413 error
                // We resize to width 1000px and compress quality to 70%
                const manipResult = await ImageManipulator.manipulateAsync(
                  photo.uri,
                  [{ resize: { width: 1000 } }],
                  { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG }
                );

                // 3. Send the optimized image URI to the main app
                onSnap(manipResult.uri);
              }
            }}
          >
            <Text style={styles.snapText}>SNAP</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  permissionContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFF',
    paddingHorizontal: 30,
  },
  permissionIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  permissionTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#4B4B4B',
    marginBottom: 12,
    textAlign: 'center',
  },
  permissionText: {
    fontSize: 15,
    color: '#777777',
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 28,
    lineHeight: 22,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 40,
    zIndex: 10,
  },
  snapButton: {
    backgroundColor: '#58CC02',
    paddingVertical: 20,
    paddingHorizontal: 40,
    borderRadius: 30,
    borderWidth: 4,
    borderColor: '#46A302',
  },
  snapText: {
    color: 'white',
    fontWeight: '900',
    fontSize: 18,
  },
  closeButton: {
    position: 'absolute',
    top: 50,
    left: 20,
    backgroundColor: '#FF4B4B',
    padding: 15,
    borderRadius: 20,
  },
  buttonText: {
    color: 'white',
    fontWeight: 'bold',
  },
});